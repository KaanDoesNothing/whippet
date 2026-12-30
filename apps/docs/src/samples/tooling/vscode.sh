# From a checkout of the Whippet repository: build the extension into packages/vscode-whippet/dist,
# then open VS Code with it loaded
bun run --filter vscode-whippet build
code --extensionDevelopmentPath="$PWD/packages/vscode-whippet" .
