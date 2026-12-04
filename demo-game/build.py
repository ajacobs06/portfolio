#!/usr/bin/env python3
"""Builds the browser demo of the Java text game into site/demos/text-game/.

The game's code is used as it is, except that four import lines are swapped on a
temporary copy so that Scanner waits for the web page. Needs git, a JDK and Maven.
"""
import argparse
import hashlib
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

REPO = "https://github.com/ajacobs06/Text-Based-Game.git"
PINNED = "0aaa41b9808ee01469454e54f7fb45f6b5d4f355"

HERE = Path(__file__).resolve().parent
OUT = HERE.parent / "site/demos/text-game"
ORIGINAL = "import java.util.Scanner;"
SWAPS = {
    "Game.java": "import textadventure.web.Scanner;",
    "gameobjects/Equipment.java": "import textadventure.web.Scanner;",
    "gameobjects/Fight.java": "import textadventure.web.Scanner;",
    "utils/GameStateFileParser.java": "import textadventure.web.file.Scanner;",
}
SHELL = ["game.js", "hints.js", "game.css", "poster.png"]


def run(*command, cwd=None):
    return subprocess.run(command, cwd=cwd, check=True, capture_output=True, text=True).stdout.strip()


def fetch(source, work):
    if source is None:
        source = work / "game"
        run("git", "clone", "-q", REPO, str(source))
        run("git", "checkout", "-q", PINNED, cwd=source)
    head = run("git", "rev-parse", "HEAD", cwd=source)
    if head != PINNED:
        sys.exit(f"{source} is at {head}, but the build is pinned to {PINNED}")
    if run("git", "status", "--porcelain", cwd=source):
        sys.exit(f"{source} has uncommitted changes")
    return source


def swap_scanners(java):
    game = java / "textadventure"
    found = sorted(p.relative_to(game).as_posix() for p in game.rglob("*.java")
                   if ORIGINAL in p.read_text(encoding="utf-8").splitlines())
    if found != sorted(SWAPS):
        sys.exit(f"expected '{ORIGINAL}' in exactly {sorted(SWAPS)}, found it in {found}")
    for name, line in SWAPS.items():
        path = game / name
        path.write_bytes(path.read_bytes().replace(ORIGINAL.encode(), line.encode(), 1))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", type=Path, help="a local checkout of the game, at the pinned commit")
    args = parser.parse_args()
    with tempfile.TemporaryDirectory() as temp:
        work = Path(temp)
        source = fetch(args.source.resolve() if args.source else None, work)
        java = work / "build/src/main/java"
        shutil.copytree(source / "src", java)
        swap_scanners(java)
        shutil.copytree(HERE / "java", java, dirs_exist_ok=True)
        shutil.copy(HERE / "pom.xml", work / "build/pom.xml")
        try:
            run("mvn", "-q", "-B", "package", cwd=work / "build")
        except subprocess.CalledProcessError as error:
            sys.exit(error.stdout[-4000:] + error.stderr[-2000:])

        files = {"classes.js": work / "build/target/js/classes.js", "game.txt": source / "data/game.txt"}
        files.update({name: HERE / "shell" / name for name in SHELL if (HERE / "shell" / name).exists()})
        digest = hashlib.sha256()
        for name in sorted(files):
            digest.update(name.encode() + b"\0" + files[name].read_bytes())
        build = f"b/{digest.hexdigest()[:12]}"

        shutil.rmtree(OUT / "b", ignore_errors=True)
        (OUT / build).mkdir(parents=True)
        for name, path in files.items():
            shutil.copyfile(path, OUT / build / name)
        page = HERE / "shell/index.html"
        if page.exists():
            (OUT / "index.html").write_text(page.read_text(encoding="utf-8").replace("{b}", build), encoding="utf-8")
        print(f"built {OUT / build}")


if __name__ == "__main__":
    main()
