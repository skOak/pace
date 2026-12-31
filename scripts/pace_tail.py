"""Install independent LAN and optional Tailscale listeners in the Mac login session."""

import ipaddress
import os
from pathlib import Path
import plistlib
import socket
import subprocess
import sys
import tempfile


NETWORKS = {
    "lan": ipaddress.IPv4Network("192.168.0.0/24"),
    "tail": ipaddress.IPv4Network("100.64.0.0/10"),
}
NGINX = "/opt/homebrew/opt/nginx/bin/nginx"
DOMAIN = f"gui/{os.getuid()}"


def render(address, port, network="tail"):
    cidr = NETWORKS[network]
    ip = ipaddress.IPv4Address(address)
    if ip not in cidr or ip in (cidr.network_address, cidr.broadcast_address):
        raise ValueError(f"{network} 需要 {cidr} 网段的主机地址")
    if not port.isascii() or not port.isdigit() or port.startswith("0") or not 1 <= int(port) <= 65535:
        raise ValueError("无效的 Pace 端口")
    template = Path(__file__).with_name("pace-tail.conf").read_text()
    return (template.replace("@NAME@", network).replace("@CIDR@", str(cidr))
            .replace("@IP@", str(ip)).replace("@PORT@", port).encode())


def command(root):
    return [NGINX, "-p", str(root) + "/", "-c", "nginx.conf", "-e", "stderr"]


def installed(service):
    return subprocess.run(["launchctl", "print", service], stdout=subprocess.DEVNULL,
                          stderr=subprocess.DEVNULL).returncode == 0


def sync(address, port, check, network="tail"):
    label = f"local.pace.{network}"
    service = f"{DOMAIN}/{label}"
    root = Path.home() / "Library/Application Support/Pace" / network
    agent = Path.home() / f"Library/LaunchAgents/{label}.plist"
    if not address and network == "tail":
        if not check and agent.exists():
            if installed(service):
                subprocess.run(["launchctl", "bootout", service], check=True)
            agent.unlink()
        return

    config = render(address, port, network)
    with tempfile.TemporaryDirectory() as directory:
        (Path(directory) / "nginx.conf").write_bytes(config)
        subprocess.run(command(directory) + ["-t", "-q"], check=True)
    if check:
        return

    plist = plistlib.dumps(dict(Label=label, ProgramArguments=command(root),
                                WorkingDirectory=str(root), RunAtLoad=True,
                                KeepAlive=True, ThrottleInterval=15))
    conf = root / "nginx.conf"
    active = installed(service)
    if active and agent.exists() and agent.read_bytes() == plist and conf.exists() and conf.read_bytes() == config:
        return
    if network == "lan" and not active:
        # nginx -t cannot detect whether OrbStack still owns this socket.
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as probe:
            probe.bind((address, int(port)))
    if active:
        subprocess.run(["launchctl", "bootout", service], check=True)
    root.mkdir(parents=True, exist_ok=True)
    agent.parent.mkdir(parents=True, exist_ok=True)
    conf.write_bytes(config)
    agent.write_bytes(plist)
    subprocess.run(["launchctl", "bootstrap", DOMAIN, agent], check=True)


if __name__ == "__main__":
    os.umask(0o077)
    # Existing three-argument invocations target the optional Tailscale agent.
    mode, ip, http_port = sys.argv[1:4]
    scope = sys.argv[4] if len(sys.argv) == 5 else "tail"
    if len(sys.argv) > 5 or mode not in ("check", "apply") or scope not in NETWORKS:
        raise SystemExit("expected check|apply IP PORT [lan|tail]")
    sync(ip, http_port, mode == "check", scope)
