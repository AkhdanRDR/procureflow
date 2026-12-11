"""
llm_client.py - wrapper pemanggil LLM dengan timeout dan provider fallback chain.

Konfigurasi dibaca dari environment / .env, sesuai .env.example proyek:

    LLM_PRIMARY=anthropic:claude-sonnet-5-5     # format provider:model-id
    LLM_FALLBACK=anthropic:claude-haiku-5-5     # boleh beberapa, pisahkan koma
    LLM_TIMEOUT_SECONDS=15                      # timeout per percobaan (default 30)
    LLM_CACHE_MODE=readwrite                    # off | read | write | readwrite

Opsional:
    LLM_TOTAL_TIMEOUT_SECONDS   batas total semua percobaan (default 90, 0 = tanpa batas)
    LLM_MAX_RETRIES             retry per provider untuk error sementara (default 1)

API key per provider (nama ini asumsi, cek .env Anda):
    ANTHROPIC_API_KEY, OPENAI_API_KEY; opsional <NAMA>_BASE_URL

Urutan percobaan: LLM_PRIMARY dulu, lalu LLM_FALLBACK dari kiri ke kanan.
Model ID tidak ditulis di kode; semuanya dari env.

Dependensi: pip install httpx python-dotenv
"""
from __future__ import annotations

import hashlib
import json
import logging
import os
import time
from dataclasses import dataclass
from typing import Any, Protocol

import httpx

try:  # opsional: muat .env kalau python-dotenv terpasang
    from dotenv import load_dotenv

    load_dotenv()
except ImportError:
    pass

log = logging.getLogger("llm_client")

# Status HTTP yang layak dicoba ulang (error sementara).
RETRYABLE_STATUS = {408, 409, 429, 500, 502, 503, 504, 529}


# --------------------------------------------------------------------------- #
# Error dan tipe data
# --------------------------------------------------------------------------- #
class LLMError(Exception):
    """Error dasar untuk wrapper ini."""


class ProviderError(LLMError):
    def __init__(self, provider: str, message: str, retryable: bool):
        super().__init__(f"[{provider}] {message}")
        self.provider = provider
        self.retryable = retryable


class AllProvidersFailed(LLMError):
    def __init__(self, errors: list[ProviderError]):
        self.errors = errors
        detail = "; ".join(str(e) for e in errors) or "tidak ada provider yang dicoba"
        super().__init__(f"Semua provider gagal: {detail}")


@dataclass(frozen=True)
class ProviderConfig:
    name: str
    kind: str  # "anthropic" | "openai"
    model: str
    api_key: str
    base_url: str
    timeout: float
    max_retries: int
    max_tokens_param: str = "max_tokens"


@dataclass(frozen=True)
class LLMResponse:
    text: str
    provider: str
    model: str
    latency_s: float
    attempts: int  # total percobaan sampai berhasil (semua provider)
    raw: dict[str, Any]
    cached: bool = False


class Cache(Protocol):
    """Antarmuka cache PostgreSQL."""

    def get(self, key: str) -> dict[str, Any] | None: ...

    def set(
        self,
        key: str,
        value: dict[str, Any],
        *,
        request: dict[str, Any],
        model: str,
    ) -> None: ...


def request_hash(model: str, request: dict[str, Any]) -> str:
    payload = {
        "model": model,
        "request": request,
    }

    canonical = json.dumps(
        payload,
        sort_keys=True,
        ensure_ascii=False,
        separators=(",", ":"),
    )

    return hashlib.sha256(canonical.encode("utf-8")).hexdigest()


# Registry provider. Tambah provider OpenAI-compatible lain di sini.
_REGISTRY: dict[str, dict[str, str]] = {
    "anthropic": {
        "kind": "anthropic",
        "env": "ANTHROPIC",
        "base_url": "https://api.deepseek.com/anthropic",
    },
    "openai": {
        "kind": "openai",
        "env": "OPENAI",
        "base_url": "https://api.deepseek.com/",
        "max_tokens_param": "max_completion_tokens",
    },
}


# --------------------------------------------------------------------------- #
# Membangun konfigurasi dari environment
# --------------------------------------------------------------------------- #
def _parse_spec(spec: str) -> tuple[str, str]:
    """'anthropic:claude-sonnet-5-5' -> ('anthropic', 'claude-sonnet-5-5')."""
    provider, sep, model = spec.strip().partition(":")
    provider, model = provider.strip().lower(), model.strip()
    if not sep or not provider or not model:
        raise ValueError(f"Format salah: '{spec}'. Gunakan provider:model-id")
    return provider, model


def load_chain_from_env() -> list[ProviderConfig]:
    primary = os.getenv("LLM_PRIMARY", "").strip()
    if not primary:
        raise ValueError("LLM_PRIMARY belum diisi di .env (lihat .env.example)")
    fallbacks = [x for x in os.getenv("LLM_FALLBACK", "").split(",") if x.strip()]

    default_timeout = float(os.getenv("LLM_TIMEOUT_SECONDS", "30"))
    default_retries = int(os.getenv("LLM_MAX_RETRIES", "1"))

    chain: list[ProviderConfig] = []
    for spec in [primary, *fallbacks]:
        name, model = _parse_spec(spec)
        reg = _REGISTRY.get(name)
        if reg is None:
            raise ValueError(f"Provider '{name}' tidak dikenal. Pilihan: {', '.join(_REGISTRY)}")
        prefix = reg["env"]
        api_key = os.getenv(f"{prefix}_API_KEY", "").strip()
        if not api_key:
            log.warning("%s dilewati: %s_API_KEY belum diisi", spec, prefix)
            continue
        chain.append(
            ProviderConfig(
                name=name,
                kind=reg["kind"],
                model=model,
                api_key=api_key,
                base_url=os.getenv(f"{prefix}_BASE_URL", reg["base_url"]).rstrip("/"),
                timeout=float(os.getenv(f"{prefix}_TIMEOUT_SECONDS", default_timeout)),
                max_retries=default_retries,
                max_tokens_param=reg.get("max_tokens_param", "max_tokens"),
            )
        )

    if not chain:
        raise ValueError("Tidak ada provider siap pakai. Isi API key di .env (lihat .env.example).")
    return chain


# --------------------------------------------------------------------------- #
# Client
# --------------------------------------------------------------------------- #
class LLMClient:
    def __init__(
        self,
        chain: list[ProviderConfig] | None = None,
        total_timeout: float | None = None,
        backoff_base: float = 0.5,
        cache: Cache | None = None,
        cache_mode: str | None = None,
    ):
        self.cache = cache
        mode = (cache_mode or os.getenv("LLM_CACHE_MODE", "readwrite")).strip().lower()
        if mode not in {"off", "read", "write", "readwrite"}:
            raise ValueError(f"LLM_CACHE_MODE tidak valid: '{mode}' (off | read | write | readwrite)")
        self.cache_mode = mode
        self.chain = chain or load_chain_from_env()
        if total_timeout is None:
            total_timeout = float(os.getenv("LLM_TOTAL_TIMEOUT_SECONDS", "90"))
        self.total_timeout = total_timeout  # 0 = tanpa batas
        self.backoff_base = backoff_base
        self._http = httpx.Client()

    # -- context manager ---------------------------------------------------- #
    def close(self) -> None:
        self._http.close()

    def __enter__(self) -> "LLMClient":
        return self

    def __exit__(self, *exc: object) -> None:
        self.close()

    # -- API publik --------------------------------------------------------- #
    def complete(
        self,
        prompt: str | None = None,
        *,
        messages: list[dict[str, str]] | None = None,
        system: str | None = None,
        max_tokens: int = 1024,
        temperature: float | None = None,
    ) -> LLMResponse:
        """Panggil LLM. Beri `prompt` (string) atau `messages` (list role/content)."""
        if (prompt is None) == (messages is None):
            raise ValueError("Isi salah satu: prompt atau messages")
        msgs = messages if messages is not None else [{"role": "user", "content": prompt}]

        request = {
            "messages": msgs,
            "system": system,
            "max_tokens": max_tokens,
            "temperature": temperature,
        }
        
        started = time.monotonic()
        deadline = started + self.total_timeout if self.total_timeout > 0 else None
        errors: list[ProviderError] = []
        attempts = 0

        for cfg in self.chain:
            key = request_hash(cfg.model, request)

            # Periksa cache untuk model yang sedang dicoba
            if self.cache is not None and self.cache_mode in ("read", "readwrite"):
                try:
                    hit = self.cache.get(key)
                except Exception as e:
                    log.warning("Cache get gagal, lanjut ke API: %s", e)
                    hit = None

                if hit:
                    log.info("Cache hit %s", key[:12])
                    return LLMResponse(
                        text=hit["text"],
                        provider=hit.get("provider", "cache"),
                        model=hit.get("model", cfg.model),
                        latency_s=0.0,
                        attempts=0,
                        raw=hit.get("raw", {}),
                        cached=True,
                    )

            for attempt in range(cfg.max_retries + 1):
                remaining = None if deadline is None else deadline - time.monotonic()
                if remaining is not None and remaining <= 0:
                    errors.append(
                        ProviderError(cfg.name, "batas waktu total habis", False)
                    )
                    raise AllProvidersFailed(errors)

                timeout = cfg.timeout if remaining is None else min(cfg.timeout, remaining)
                attempts += 1
                t0 = time.monotonic()

                try:
                    text, raw = self._call(
                        cfg, msgs, system, max_tokens, temperature, timeout
                    )
                except ProviderError as err:
                    errors.append(err)
                    log.warning(
                        "%s gagal (percobaan %d/%d, retryable=%s): %s",
                        cfg.model, attempt + 1, cfg.max_retries + 1,
                        err.retryable, err,
                    )
                    if not err.retryable:
                        break
                    if attempt < cfg.max_retries:
                        time.sleep(self.backoff_base * (2**attempt))
                    continue

                result = LLMResponse(
                    text=text,
                    provider=cfg.name,
                    model=cfg.model,
                    latency_s=time.monotonic() - t0,
                    attempts=attempts,
                    raw=raw,
                )

                if self.cache is not None and self.cache_mode in ("write", "readwrite"):
                    try:
                        self.cache.set(
                            key,
                            {
                                "text": text,
                                "provider": cfg.name,
                                "model": cfg.model,
                                "raw": raw,
                            },
                            request=request,
                            model=cfg.model,
                        )
                    except Exception as e:
                        log.warning("Cache set gagal: %s", e)

                return result

            log.info("Beralih dari model '%s' ke berikutnya", cfg.model)

        raise AllProvidersFailed(errors)


    # -- internal ----------------------------------------------------------- #
    def _call(
        self,
        cfg: ProviderConfig,
        messages: list[dict[str, str]],
        system: str | None,
        max_tokens: int,
        temperature: float | None,
        timeout: float,
    ) -> tuple[str, dict[str, Any]]:
        if cfg.kind == "anthropic":
            url = f"{cfg.base_url}/v1/messages"
            headers = {
                "x-api-key": cfg.api_key,
                "anthropic-version": "2023-06-01",
                "content-type": "application/json",
            }
            body: dict[str, Any] = {
                "model": cfg.model,
                "max_tokens": max_tokens,
                "messages": messages,
            }
            if system:
                body["system"] = system
            if temperature is not None:
                body["temperature"] = temperature
        else:  # openai-compatible
            url = f"{cfg.base_url}/chat/completions"
            headers = {
                "Authorization": f"Bearer {cfg.api_key}",
                "content-type": "application/json",
            }
            msgs = ([{"role": "system", "content": system}] if system else []) + messages
            body = {"model": cfg.model, "messages": msgs, cfg.max_tokens_param: max_tokens}
            if temperature is not None:
                body["temperature"] = temperature

        try:
            resp = self._http.post(url, headers=headers, json=body, timeout=timeout)
        except httpx.TimeoutException as e:
            raise ProviderError(cfg.name, f"timeout setelah {timeout:.0f}s", True) from e
        except httpx.TransportError as e:
            raise ProviderError(cfg.name, f"koneksi gagal: {e}", True) from e

        if resp.status_code != 200:
            snippet = resp.text[:300].replace("\n", " ")
            raise ProviderError(
                cfg.name,
                f"HTTP {resp.status_code}: {snippet}",
                resp.status_code in RETRYABLE_STATUS,
            )

        try:
            data = resp.json()
            if cfg.kind == "anthropic":
                text = "".join(
                    b.get("text", "") for b in data["content"] if b.get("type") == "text"
                )
            else:
                text = data["choices"][0]["message"]["content"] or ""
        except (ValueError, KeyError, IndexError, TypeError) as e:
            raise ProviderError(cfg.name, f"format respons tidak dikenali: {e}", False) from e

        return text, data


# --------------------------------------------------------------------------- #
# Contoh pemakaian
# --------------------------------------------------------------------------- #
if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(message)s")
    with LLMClient() as client:
        result = client.complete("Balas dengan satu kata: halo", max_tokens=20)
        print(f"{result.provider} / {result.model} ({result.latency_s:.2f}s): {result.text}")