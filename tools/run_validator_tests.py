import argparse
import os
import subprocess
import sys
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path


def _run_file(args: tuple[str, str]) -> tuple[str, int, str, str]:
    directory, name = args
    result = subprocess.run(
        [sys.executable, "-m", "unittest", "discover", "-s", directory, "-p", name],
        capture_output=True,
        text=True,
        check=False,
    )
    return name, result.returncode, result.stdout, result.stderr


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--dir", type=Path, default=Path(__file__).resolve().parent)
    parser.add_argument("--pattern", default="test_validate_*.py")
    ns = parser.parse_args(argv)

    directory = ns.dir.resolve()
    files = sorted(p.name for p in directory.glob(ns.pattern) if p.is_file())
    if not files:
        print(f"validator tests: no files matched {ns.pattern} in {directory}", file=sys.stderr)
        return 5

    workers = min(len(files), os.cpu_count() or 1)
    exit_code = 0
    with ProcessPoolExecutor(max_workers=workers) as pool:
        results = list(pool.map(_run_file, [(str(directory), name) for name in files]))

    for name, code, stdout, stderr in results:
        if stdout:
            sys.stdout.write(stdout)
        if stderr:
            sys.stderr.write(stderr)
        if code != 0 and exit_code == 0:
            exit_code = code
        if code != 0:
            print(f"validator tests: {name} exited with {code}", file=sys.stderr)

    return exit_code


if __name__ == "__main__":
    raise SystemExit(main())
