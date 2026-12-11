"""
llm_cache.py - cache respons LLM di Postgres (tabel agent.llm_cache).

Dipakai oleh LLMClient (llm_client.py):

    from app.llm_cache import PostgresCache
    from app.llm_client import LLMClient

    client = LLMClient(cache=PostgresCache())

Alur (ada di LLMClient.complete): hitung hash request -> get(key) -> kalau ada,
kembalikan; kalau tidak, panggil API lalu set(key, ...). Mode dikontrol
LLM_CACHE_MODE (off | read | write | readwrite).

Koneksi dibaca dari DATABASE_URL (asumsi nama variabel, sesuaikan dengan
.env.example), contoh:
    DATABASE_URL=postgresql://postgres:@localhost:5432/agent_db

Dependensi: pip install "psycopg[binary]"
"""
from __future__ import annotations

import logging
import os
from typing import Any

import psycopg
from psycopg.types.json import Jsonb

log = logging.getLogger("llm_cache")

_SELECT = "SELECT response FROM agent.llm_cache WHERE cache_key = %s"
_INSERT = """
    INSERT INTO agent.llm_cache (cache_key, model, request, response)
    VALUES (%s, %s, %s, %s)
    ON CONFLICT (cache_key) DO NOTHING
"""


class PostgresCache:
    """Cache sederhana: satu koneksi autocommit, tersambung ulang kalau terputus."""

    def __init__(self, dsn: str | None = None):
        self.dsn = dsn or os.getenv("DATABASE_URL", "")
        if not self.dsn:
            raise ValueError("DATABASE_URL belum diisi (lihat .env.example)")
        self._conn: psycopg.Connection | None = None

    # -- koneksi ------------------------------------------------------------ #
    def _connection(self) -> psycopg.Connection:
        if self._conn is None or self._conn.closed:
            self._conn = psycopg.connect(self.dsn, autocommit=True, connect_timeout=5)
        return self._conn

    def close(self) -> None:
        if self._conn is not None and not self._conn.closed:
            self._conn.close()
        self._conn = None

    def __enter__(self) -> "PostgresCache":
        return self

    def __exit__(self, *exc: object) -> None:
        self.close()

    # -- antarmuka Cache (dipanggil LLMClient) ------------------------------ #
    def get(self, key: str):
        conn = self._connection()

        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT response
                FROM agent.llm_cache
                WHERE cache_key = %s
                """,
                (key,)
            )

            row = cur.fetchone()

            if row is None:
                return None

            cur.execute(
                """
                UPDATE agent.llm_cache
                SET hits = hits + 1,
                    last_hit_at = NOW()
                WHERE cache_key = %s
                """,
                (key,)
            )

            return row[0]

    def set(self, key: str, value: dict[str, Any], *, request: dict[str, Any], model: str,) -> None:
        self._connection().execute(_INSERT, (key, model, Jsonb(request), Jsonb(value)))


# --------------------------------------------------------------------------- #
# Uji cepat koneksi: python -m app.llm_cache
# --------------------------------------------------------------------------- #
if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(message)s")
    try:
        from dotenv import load_dotenv

        load_dotenv()
    except ImportError:
        pass

    with PostgresCache() as cache:
        key = "selftest-llm-cache"
        cache.set(key, {"text": "ok"}, request={"messages": [{"role": "user", "content": "selftest"}]}, model="selftest",)
        print("get ->", cache.get(key))
        cache._connection().execute("DELETE FROM agent.llm_cache WHERE cache_key = %s", (key,))
        print("get setelah dihapus ->", cache.get(key))