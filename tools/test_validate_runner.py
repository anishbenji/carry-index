import os
import subprocess
import sys
import tempfile
import textwrap
import unittest
from pathlib import Path

RUNNER = Path(__file__).resolve().parent / "run_validator_tests.py"


class ValidatorRunnerTests(unittest.TestCase):
    def _run(self, directory: Path, pattern: str = "test_validate_*.py") -> subprocess.CompletedProcess[str]:
        return subprocess.run(
            [sys.executable, str(RUNNER), "--dir", str(directory), "--pattern", pattern],
            capture_output=True,
            text=True,
            check=False,
        )

    def test_runs_every_matching_file_and_passes_when_all_pass(self) -> None:
        with tempfile.TemporaryDirectory(prefix="cj-runner-pass-") as tmp:
            root = Path(tmp)
            markers = root / "markers"
            markers.mkdir()
            for name in ("a", "b", "c"):
                (root / f"test_validate_{name}.py").write_text(
                    textwrap.dedent(
                        f"""
                        import pathlib, unittest
                        class T(unittest.TestCase):
                            def test_ok(self):
                                pathlib.Path({str(markers / name)!r}).write_text("ok")
                        """
                    ),
                    encoding="utf-8",
                )
            res = self._run(root)
            self.assertEqual(res.returncode, 0, res.stdout + res.stderr)
            self.assertEqual(sorted(os.listdir(markers)), ["a", "b", "c"])

    def test_fails_when_any_file_fails(self) -> None:
        with tempfile.TemporaryDirectory(prefix="cj-runner-fail-") as tmp:
            root = Path(tmp)
            (root / "test_validate_ok.py").write_text(
                "import unittest\nclass T(unittest.TestCase):\n    def test_ok(self): pass\n",
                encoding="utf-8",
            )
            (root / "test_validate_bad.py").write_text(
                "import unittest\nclass T(unittest.TestCase):\n    def test_bad(self): self.fail('boom')\n",
                encoding="utf-8",
            )
            res = self._run(root)
            self.assertNotEqual(res.returncode, 0)
            self.assertIn("boom", res.stdout + res.stderr)

    def test_fails_closed_when_no_files_match(self) -> None:
        with tempfile.TemporaryDirectory(prefix="cj-runner-empty-") as tmp:
            res = self._run(Path(tmp))
            self.assertEqual(res.returncode, 5, res.stdout + res.stderr)

    def test_fails_closed_when_a_matched_file_has_no_tests(self) -> None:
        with tempfile.TemporaryDirectory(prefix="cj-runner-notests-") as tmp:
            root = Path(tmp)
            (root / "test_validate_empty.py").write_text("# no tests\n", encoding="utf-8")
            res = self._run(root)
            self.assertEqual(res.returncode, 5, res.stdout + res.stderr)


if __name__ == "__main__":
    unittest.main()
