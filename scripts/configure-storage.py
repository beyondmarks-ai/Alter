"""Create Alter's private container and configure server-only storage credentials."""
import json
import os
from pathlib import Path
import secrets
import shutil
import subprocess

root = Path(__file__).resolve().parents[1]
az = shutil.which("az")
assert az, "Azure CLI is required"
account = "railguarddata617db570"
group = "railway-guard-rg"
result = subprocess.run([az, "storage", "account", "show-connection-string", "-g", group, "-n", account, "-o", "json"], capture_output=True, text=True, check=True)
connection = json.loads(result.stdout)["connectionString"]
environment = dict(os.environ, AZURE_STORAGE_CONNECTION_STRING=connection)
result = subprocess.run([az, "storage", "container", "create", "--name", "alter-chats", "--public-access", "off", "-o", "json"], env=environment, capture_output=True, text=True)
if result.returncode:
    raise RuntimeError("Couldn't create the private Azure chat container.")
path = root / ".env.local"
lines = path.read_text(encoding="utf-8").splitlines() if path.exists() else []
lines = [line for line in lines if not line.startswith(("AZURE_CHAT_STORAGE=", "AZURE_CHAT_CONTAINER="))]
lines.extend([f"AZURE_CHAT_STORAGE={connection}", "AZURE_CHAT_CONTAINER=alter-chats"])
if not any(line.startswith("CHAT_SESSION_SECRET=") for line in lines):
    lines.append(f"CHAT_SESSION_SECRET={secrets.token_hex(32)}")
path.write_text("\n".join(lines) + "\n", encoding="utf-8")
print(f"Configured private container alter-chats in {account}. Credentials remain server-only.")
