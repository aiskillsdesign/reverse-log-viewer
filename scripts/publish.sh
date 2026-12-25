#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
account=${1:?Usage: bash scripts/publish.sh ACCOUNT_EMAIL PUBLISHER_ID}
publisher=${2:?Missing Marketplace publisher ID}
[[ "$publisher" =~ ^[a-zA-Z0-9][a-zA-Z0-9-]*$ ]] || exit 2
unset VSCE_PAT AZURE_CLIENT_ID AZURE_TENANT_ID
actual=$(az account show --query user.name -o tsv)
if [[ "$actual" != "$account" ]]; then
  echo "Azure CLI account mismatch. Sign in with the requested account." >&2
  exit 1
fi
vsce=./node_modules/.bin/vsce
"$vsce" verify-pat "$publisher" --azure-credential
npm pkg set "publisher=$publisher"
npm test
npm run package
package=$(node -p 'const p=require("./package.json"); p.name+"-"+p.version+".vsix"')
unzip -tq "$package"
[[ "$(az account show --query user.name -o tsv)" == "$account" ]] || exit 1
"$vsce" publish --azure-credential --packagePath "$package"
