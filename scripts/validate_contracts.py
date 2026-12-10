"""CI + local check: python scripts/validate_contracts.py"""
import json, pathlib, sys, yaml
from jsonschema import Draft202012Validator
sys.path.insert(0, str(pathlib.Path(__file__).parent))
ROOT = pathlib.Path(__file__).resolve().parent.parent
C = ROOT / "contracts"
ok = True
schema = json.loads((C / "events.schema.json").read_text()); Draft202012Validator.check_schema(schema)
v = Draft202012Validator(schema, format_checker=Draft202012Validator.FORMAT_CHECKER)
last = 0
for n, line in enumerate((C / "fixtures/golden-run.events.jsonl").read_text().splitlines(), 1):
    e = json.loads(line)["event"]
    errs = list(v.iter_errors(e))
    if errs: ok = False; print(f"fixture line {n} ({e['type']}): {errs[0].message[:200]}")
    if e["seq"] != last + 1: ok = False; print("seq gap at line", n)
    last = e["seq"]
import hashlib
for vec in json.loads((C / "hash-test-vectors.json").read_text())["vectors"]:
    p = json.loads(vec["input_json_text"]); p["items"] = sorted(p["items"], key=lambda i: (i["supplier_id"], i["sku"]))
    c = json.dumps(p, sort_keys=True, separators=(",", ":"), ensure_ascii=False)
    h = "sha256:" + hashlib.sha256(c.encode()).hexdigest()
    if c != vec["canonical"] or h != vec["expected_hash"]: ok = False; print("hash vector mismatch:", vec["name"])
from openapi_spec_validator import validate
for f in sorted(C.glob("*.openapi.yaml")):
    try: validate(yaml.safe_load(f.read_text())); print("openapi ok:", f.name)
    except Exception as ex: ok = False; print("openapi INVALID:", f.name, str(ex)[:300])
print("contracts OK" if ok else "contracts FAILED"); sys.exit(0 if ok else 1)
