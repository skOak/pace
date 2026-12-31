"""Install the optional Pace Tailscale listener in the Mac login session."""

import ipaddress
import os
from pathlib import Path
import plistlib
import subprocess
import sys
import tempfile


LABEL = "local.pace.tail"
NGINX = "/opt/homebrew/opt/nginx/bin/nginx"
DOMAIN = f"gui/{os.getuid()}"
SERVICE = f"{DOMAIN}/{LABEL}"
ROOT = Path.home() / "Library/Application Support/Pace/tail"
PLIST = Path.home() / f"Library/LaunchAgents/{LABEL}.plist"


def render(address, port):
    if ipaddress.IPv4Address(address) not in ipaddress.IPv4Network("100.64.0.0/10"):
        raise ValueError("需要 Tailscale IPv4 地址")
    if not port.isascii() or not port.isdigit() or not 1 <= int(port) <= 65535:
        raise ValueError("无效的 Pace 端口")
    template = Path(__file__).with_name("pace-tail.conf").read_text()
    return template.replace("@TAIL_IP@", address).replace("@PORT@", str(int(port))).encode()


def command(root):
    return [NGINX, "-p", str(root) + "/", "-c", "nginx.conf", "-e", "stderr"]


def installed():
    return subprocess.run(["launchctl", "print", SERVICE], stdout=subprocess.DEVNULL,
                          stderr=subprocess.DEVNULL).returncode == 0


def sync(address, port, check):
    if not address:
        if not check and PLIST.exists():
            if installed():
                subprocess.run(["launchctl", "bootout", SERVICE], check=True)
            PLIST.unlink()
        return

    config = render(address, port)
    with tempfile.TemporaryDirectory() as directory:
        (Path(directory) / "nginx.conf").write_bytes(config)
        subprocess.run(command(directory) + ["-t", "-q"], check=True)
    if check:
        return

    plist = plistlib.dumps(dict(Label=LABEL, ProgramArguments=command(ROOT),
                                WorkingDirectory=str(ROOT), RunAtLoad=True,
                                KeepAlive=True, ThrottleInterval=15))
    conf = ROOT / "nginx.conf"
    if installed():
        if (PLIST.exists() and PLIST.read_bytes() == plist and
                conf.exists() and conf.read_bytes() == config):
            return
        subprocess.run(["launchctl", "bootout", SERVICE], check=True)
    ROOT.mkdir(parents=True, exist_ok=True)
    PLIST.parent.mkdir(parents=True, exist_ok=True)
    conf.write_bytes(config)
    PLIST.write_bytes(plist)
    subprocess.run(["launchctl", "bootstrap", DOMAIN, PLIST], check=True)


if __name__ == "__main__":
    os.umask(0o077)
    mode, ip, http_port = sys.argv[1:]
    if mode not in ("check", "apply"):
        raise SystemExit("expected check or apply")
    sync(ip, http_port, mode == "check")
