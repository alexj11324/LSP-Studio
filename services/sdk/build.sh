#!/bin/bash
set -euo pipefail

sdk=${1:?Expected absolute SDK repository path}
out=${2:?Expected absolute output directory}
[[ "$sdk" = /* && "$out" = /* ]] || { echo "Use absolute paths" >&2; exit 1; }
mkdir -p "$out"
if [[ -n "$(ls -A "$out")" ]]; then
    echo "Expected an empty output directory" >&2
    exit 1
fi
here=$(cd "$(dirname "$0")" && pwd)
revision=$(cat "$here/revision")
work=$(mktemp -d)
trap 'find "$work" -depth -delete' EXIT
cd "$work"

# Archive only committed SDK code, the bundled examples and their notices.
mkdir sdk
git -C "$sdk" archive "$revision" pyproject.toml src/lsp LICENSE NOTICE \
    examples/change-setting examples/reframe \
    examples/move-object/capability.json examples/move-object/inputs.json | tar -x -C sdk
uv venv --managed-python --python 3.12 .venv
uv pip install --python .venv/bin/python ./sdk pyinstaller==6.22.3 pydantic==2.14.4
mkdir -p licenses/lsp
cp sdk/LICENSE sdk/NOTICE sdk/src/lsp/whitebox.LICENSE licenses/lsp/
cp "$(.venv/bin/python -c 'import sysconfig; print(sysconfig.get_path("stdlib"))')/LICENSE.txt" licenses/Python.txt
for folder in .venv/lib/python*/site-packages/*.dist-info/licenses; do
    cp -R "$folder" "licenses/$(basename "$(dirname "$folder")" .dist-info)"
done
.venv/bin/python -m PyInstaller --onedir --name lsp-validate \
    --add-data sdk/examples:examples --add-data licenses:licenses "$here/validate.py"
.venv/bin/python "$here/test.py" "$work/dist/lsp-validate/lsp-validate"
cp -R dist/lsp-validate/. "$out/"
