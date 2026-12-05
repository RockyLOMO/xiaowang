"""Send an Actions release to the pinned AnZhi SSH endpoint."""

import base64
import hashlib
import io
import json
import os
from pathlib import Path
import re
import sys
from urllib.parse import urlsplit
from uuid import uuid4

import paramiko


ROOT = "D:/xiaowang"


def config():
    try:
        secret = json.loads(os.environ["ANZHI_DEPLOY"])
        endpoint = urlsplit(secret["endpoint"])
        if (endpoint.scheme != "ssh" or endpoint.hostname != "f-li.cn"
                or endpoint.port != 5913 or not re.fullmatch(r"[\w.-]+", endpoint.username or "")
                or endpoint.password or endpoint.path or endpoint.query or endpoint.fragment):
            raise ValueError()
        key_type, host_key = secret["hostKey"].split()
        host_key = paramiko.PKey.from_type_string(key_type, base64.b64decode(host_key, validate=True))
        key = paramiko.Ed25519Key.from_private_key(io.StringIO(secret["privateKey"]))
        invite = secret["inviteCode"]
        if not re.fullmatch(r"[A-Za-z0-9_-]{16,128}", invite):
            raise ValueError()
    except (ValueError, KeyError, TypeError, AttributeError, paramiko.SSHException):
        raise SystemExit("Invalid ANZHI_DEPLOY JSON or SSH credentials.") from None
    return endpoint, host_key, key, invite


def digest(path):
    with path.open("rb") as file:
        return hashlib.file_digest(file, "sha256").hexdigest()


def execute(client, source, timeout=180):
    # Merge diagnostic output into one pipe before executing the command.
    source = "$ProgressPreference = 'SilentlyContinue'\n" + source
    channel = client.get_transport().open_session(timeout=15)
    with channel:
        channel.set_combine_stderr(True)
        channel.settimeout(timeout)
        encoded = base64.b64encode(source.encode("utf-16-le")).decode("ascii")
        channel.exec_command(f"powershell.exe -NoLogo -NoProfile -NonInteractive -EncodedCommand {encoded}")
        with channel.makefile("rb") as stream:
            for line in stream:
                print(line.decode("utf-8", errors="replace").rstrip(), flush=True)
        if channel.recv_exit_status():
            raise SystemExit("AnZhi command failed.")


def main():
    sha = os.environ["GITHUB_SHA"]
    if not re.fullmatch("[a-f0-9]{40}", sha):
        raise SystemExit("Invalid release SHA.")
    endpoint, host_key, key, invite = config()
    archive = Path("release/game.tar.gz")
    node = Path("release/node.exe")
    archive_sha, node_sha = digest(archive), digest(node)
    stage = f"{ROOT}/incoming/{uuid4().hex}"
    with paramiko.SSHClient() as client:
        client.set_missing_host_key_policy(paramiko.RejectPolicy())
        routes = [(endpoint.hostname, endpoint.port), ("cloud.f-li.cn", 6014)]
        for index, (host, port) in enumerate(routes):
            client.get_host_keys().add(f"[{host}]:{port}", host_key.get_name(), host_key)
            try:
                client.connect(host, port=port, username=endpoint.username, pkey=key,
                               allow_agent=False, look_for_keys=False, timeout=15, banner_timeout=15, auth_timeout=20)
                print(f"Connected to AnZhi through {host}:{port}", flush=True)
                break
            except (paramiko.AuthenticationException, paramiko.BadHostKeyException):
                raise
            except (OSError, EOFError, paramiko.SSHException):
                client.close()
                if index == len(routes) - 1:
                    raise
                print("Primary SSH connection failed; trying the pinned AnZhi endpoint on port 6014.", flush=True)
        client.get_transport().set_keepalive(20)
        execute(client, f"""
$ErrorActionPreference = 'Stop'
if (!(Test-Path -LiteralPath '{ROOT}/incoming')) {{ throw 'AnZhi deploy directory has not been provisioned.' }}
New-Item -ItemType Directory -Path '{stage}' | Out-Null
""")
        try:
            with client.open_sftp() as sftp:
                sftp.get_channel().settimeout(90)
                sftp.put(str(archive), f"{stage}/game.tar.gz")
                sftp.put(str(Path(__file__).with_name("activate.ps1")), f"{stage}/activate.ps1")
                try:
                    sftp.stat(f"{ROOT}/runtime/{node_sha}/node.exe")
                except FileNotFoundError:
                    sftp.put(str(node), f"{stage}/node.exe")
                try:
                    sftp.stat(f"{ROOT}/production.env")
                except FileNotFoundError:
                    with sftp.open(f"{stage}/invite.txt", "w") as remote:
                        remote.write(invite)
            execute(client, f"""
$ErrorActionPreference = 'Stop'
& '{stage}/activate.ps1' -Root '{ROOT}' -Stage '{stage}' -Version '{sha}' -ArchiveHash '{archive_sha}' -NodeHash '{node_sha}'
""")
        finally:
            execute(client, f"""
$ErrorActionPreference = 'Stop'
$path = (Resolve-Path -LiteralPath '{stage}').ProviderPath
$incoming = (Resolve-Path -LiteralPath '{ROOT}/incoming').ProviderPath
if ((Split-Path -Parent $path) -ne $incoming -or (Split-Path -Leaf $path) -cnotmatch '^[a-f0-9]{{32}}$') {{
    throw 'Unexpected staging directory.'
}}
Remove-Item -LiteralPath $path -Recurse -Force
""")


if __name__ == "__main__":
    try:
        main()
    except (paramiko.SSHException, OSError) as error:
        sys.exit(f"SSH deployment failed ({type(error).__name__}).")
