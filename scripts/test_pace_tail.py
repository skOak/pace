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
    def test_compose_keeps_the_origin_without_publishing_the_tail_address(self):
        env = dict(os.environ, PACE_TAILSCALE_IP=IP, PACE_LAN_IP=LAN, PACE_HTTP_PORT="4170",
                   PACE_DB_PASSWORD="test", PACE_REDIS_PASSWORD="test", PACE_SETUP_CODE="test",
                   PACE_JWT_SECRET="test", PACE_VISION_TOKEN="test")
        output = subprocess.check_output(
            ["docker", "compose", "-f", "compose.home.yaml", "-f", "compose.tailscale.yaml",
             "config", "--format", "json"], cwd=Path(__file__).resolve().parents[1], env=env)
        web = json.loads(output)["services"]["web"]
        self.assertCountEqual([(p["host_ip"], p["published"]) for p in web["ports"]],
                              [("127.0.0.1", "4170"), (LAN, "4170")])
        self.assertEqual(web["environment"]["PACE_TAILSCALE_ORIGIN"], f"http://{IP}:4170")
        config = tail.render(IP, "4170").decode()
        self.assertIn(f"listen {IP}:4170;", config)
        self.assertIn("proxy_pass http://127.0.0.1:4170;", config)
        self.assertIn("proxy_set_header Host $http_host;", config)

    def test_rejects_other_interfaces_and_invalid_ports(self):
        for address, port in [("0.0.0.0", "3170"), (LAN, "3170"), ("127.0.0.1", "3170"),
                              (IP, "0"), (IP, "65536"), (IP, "3170;")]:
            with self.subTest(address=address, port=port), self.assertRaises(ValueError):
                tail.render(address, port)

    def test_install_repeat_and_disable_without_touching_real_agents(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            plist = root / "test.plist"
            with patch.multiple(tail, ROOT=root, PLIST=plist), patch.object(subprocess, "run") as run:
                run.return_value.returncode = 1  # launchctl print, initially absent
                tail.sync(IP, "3170", False)
                self.assertEqual(plistlib.loads(plist.read_bytes())["Label"], "local.pace.tail")
                run.assert_called_with(["launchctl", "bootstrap", tail.DOMAIN, plist], check=True)
                run.reset_mock()
                run.return_value.returncode = 0
                tail.sync(IP, "3170", False)
                self.assertEqual([c.args[0][1] for c in run.call_args_list
                                  if c.args[0][0] == "launchctl"], ["print"])
                tail.sync("", "3170", False)
                run.assert_called_with(["launchctl", "bootout", tail.SERVICE], check=True)
                self.assertFalse(plist.exists())


if __name__ == "__main__":
    unittest.main()
