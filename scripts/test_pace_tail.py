"""Run with python3 -B scripts/test_pace_tail.py. No running containers needed."""

import json
import os
from pathlib import Path
import plistlib
import subprocess
import tempfile
import unittest
from unittest.mock import patch

import pace_tail as tail


IP = "100.100.10.10"
LAN = "192.168.0.10"


class PaceTailTest(unittest.TestCase):
    def test_compose_preserves_origins_and_only_publishes_loopback(self):
        env = dict(os.environ, PACE_TAILSCALE_IP=IP, PACE_LAN_IP=LAN, PACE_HTTP_PORT="4170",
                   PACE_DB_PASSWORD="test", PACE_REDIS_PASSWORD="test", PACE_SETUP_CODE="test",
                   PACE_JWT_SECRET="test", PACE_VISION_TOKEN="test")
        for extra in ([], ["-f", "compose.tailscale.yaml"]):
            with self.subTest(extra=extra):
                output = subprocess.check_output(
                    ["docker", "compose", "--env-file", os.devnull, "-f", "compose.home.yaml",
                     *extra, "config", "--format", "json"], cwd=Path(__file__).resolve().parents[1], env=env)
                web = json.loads(output)["services"]["web"]
                self.assertEqual([(p["host_ip"], p["published"], p["target"]) for p in web["ports"]],
                                 [("127.0.0.1", "4170", 3000)])
                self.assertEqual(web["environment"]["PACE_HOME_ORIGIN"], f"http://{LAN}:4170")
                self.assertEqual(web["environment"].get("PACE_TAILSCALE_ORIGIN"),
                                 f"http://{IP}:4170" if extra else None)

    def test_proxies_preserve_host_and_origin_and_restrict_their_own_network(self):
        for name, address, cidr in (("lan", LAN, "192.168.0.0/24"), ("tail", IP, "100.64.0.0/10")):
            with self.subTest(name=name):
                config = tail.render(address, "4170", name).decode()
                self.assertEqual(config.count("listen "), 1)
                self.assertIn(f"listen {address}:4170;", config)
                self.assertIn(f"allow {cidr};", config)
                self.assertIn("deny all;", config)
                self.assertIn(f'if ($http_host != "{address}:4170")', config)
                self.assertIn("proxy_pass http://127.0.0.1:4170;", config)
                self.assertIn("proxy_set_header Host $http_host;", config)
                self.assertIn('proxy_set_header X-Forwarded-Host "";', config)
                self.assertNotIn("proxy_set_header Origin ", config)
                self.assertNotIn("@", config)

    def test_rejects_other_interfaces_and_invalid_ports(self):
        for address, port in [("0.0.0.0", "3170"), (LAN, "3170"), ("127.0.0.1", "3170"),
                              (IP, "0"), (IP, "65536"), (IP, "3170;")]:
            with self.subTest(address=address, port=port), self.assertRaises(ValueError):
                tail.render(address, port)

        for address in ("", IP, "127.0.0.1", "0.0.0.0", "192.168.1.31", "192.168.0.0", "192.168.0.255"):
            with self.subTest(address=address), self.assertRaises(ValueError):
                tail.render(address, "3170", "lan")

    def test_check_and_port_conflict_leave_agents_untouched(self):
        with (tempfile.TemporaryDirectory() as folder, patch.object(Path, "home", return_value=Path(folder)),
              patch.object(subprocess, "run") as run, patch.object(tail.socket, "socket") as sock):
            tail.sync(LAN, "3170", True, "lan")
            sock.assert_not_called()
            self.assertEqual(run.call_args.args[0][-2:], ["-t", "-q"])
            run.return_value.returncode = 1
            sock.return_value.__enter__.return_value.bind.side_effect = OSError("address in use")
            with self.assertRaises(OSError):
                tail.sync(LAN, "3170", False, "lan")
            self.assertFalse((Path(folder) / "Library").exists())
            self.assertNotIn("bootstrap", [c.args[0][1] for c in run.call_args_list])

    def test_install_repeat_and_disable_without_touching_real_agents(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            agents = root / "Library/LaunchAgents"
            plist = agents / "local.pace.tail.plist"
            lan_plist = agents / "local.pace.lan.plist"
            with (patch.object(Path, "home", return_value=root), patch.object(subprocess, "run") as run,
                  patch.object(tail.socket, "socket") as sock):
                run.return_value.returncode = 1  # launchctl print, initially absent
                tail.sync(LAN, "3170", False, "lan")
                sock.return_value.__enter__.return_value.bind.assert_called_once_with((LAN, 3170))
                lan_agent = plistlib.loads(lan_plist.read_bytes())
                self.assertEqual(lan_agent["Label"], "local.pace.lan")
                self.assertEqual(lan_agent["WorkingDirectory"], str(root / "Library/Application Support/Pace/lan"))
                run.assert_called_with(["launchctl", "bootstrap", tail.DOMAIN, lan_plist], check=True)
                tail.sync(IP, "3170", False)
                self.assertEqual(plistlib.loads(plist.read_bytes())["Label"], "local.pace.tail")
                run.assert_called_with(["launchctl", "bootstrap", tail.DOMAIN, plist], check=True)
                run.reset_mock()
                run.return_value.returncode = 0
                tail.sync(IP, "3170", False)
                self.assertEqual([c.args[0][1] for c in run.call_args_list
                                  if c.args[0][0] == "launchctl"], ["print"])
                run.reset_mock()
                tail.sync(LAN, "3170", False, "lan")
                self.assertEqual([c.args[0][1] for c in run.call_args_list
                                  if c.args[0][0] == "launchctl"], ["print"])
                tail.sync("", "3170", False)
                run.assert_called_with(["launchctl", "bootout", f"{tail.DOMAIN}/local.pace.tail"], check=True)
                self.assertFalse(plist.exists())
                self.assertEqual(plistlib.loads(lan_plist.read_bytes()), lan_agent)


if __name__ == "__main__":
    unittest.main()
