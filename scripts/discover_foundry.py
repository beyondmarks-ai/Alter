"""Read Azure CLI deployments; save public deployment metadata, never credentials."""
import concurrent.futures
import json
from pathlib import Path
import shutil
import subprocess

ROOT = Path(__file__).resolve().parents[1]
AZ = shutil.which("az")
assert AZ, "Azure CLI is required"


def az_json(*args):
    result = subprocess.run([AZ, *args, "-o", "json"], capture_output=True, text=True, timeout=90)
    if result.returncode:
        raise RuntimeError(result.stderr.strip())
    return json.loads(result.stdout)


def inventory(account):
    deployments = az_json("cognitiveservices", "account", "deployment", "list", "-g", account["resourceGroup"], "-n", account["name"])
    return {
        "account": account["name"], "resourceGroup": account["resourceGroup"],
        "endpoint": account["properties"]["endpoint"], "location": account["location"],
        "deployments": [{"deployment": d["name"], "model": d["properties"]["model"]["name"],
                         "format": d["properties"]["model"]["format"],
                         "version": d["properties"]["model"]["version"],
                         "state": d["properties"]["provisioningState"]} for d in deployments],
    }


if __name__ == "__main__":
    accounts = [a for a in az_json("cognitiveservices", "account", "list") if a["kind"] in ("OpenAI", "AIServices")]
    with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
        data = list(pool.map(inventory, accounts))
    (ROOT / "evidence" / "azure-inventory.json").write_text(json.dumps(data, indent=2), encoding="utf-8")
    for account in data:
        print(account["account"], [(d["model"], d["state"]) for d in account["deployments"]], flush=True)
