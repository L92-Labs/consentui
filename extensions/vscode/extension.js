// ConsentUI VS Code extension. Reuses the packaged init and review logic; no network calls.
const vscode = require("vscode");
const lib = import("./lib.mjs");

const frameworkFor = (languageId, fileName) =>
  /\.astro$/.test(fileName) ? "astro"
  : /\.svelte$/.test(fileName) ? "sveltekit"
  : languageId === "vue" ? "vue"
  : /\.liquid$/.test(fileName) ? "shopify"
  : ["typescriptreact", "javascriptreact"].includes(languageId) ? "react"
  : "html";

async function insertSnippet() {
  const editor = vscode.window.activeTextEditor;
  if (!editor) return vscode.window.showWarningMessage("Open a file first.");
  const { snippetFor, frameworks } = await lib;
  const config = vscode.workspace.getConfiguration("consentui");
  const project = config.get("project") || (await vscode.window.showInputBox({ prompt: "ConsentUI project ID", validateInput: (v) => (/^[a-f0-9-]{36}$/.test(v) ? null : "Enter a project UUID") }));
  if (!project) return;
  const guess = frameworkFor(editor.document.languageId, editor.document.fileName);
  const framework = await vscode.window.showQuickPick([guess, ...frameworks.filter((f) => f !== guess)], { placeHolder: "Framework" });
  if (!framework) return;
  try {
    const text = snippetFor(framework, project, config.get("base"));
    await editor.insertSnippet(new vscode.SnippetString(text.replace(/[$}\\]/g, "\\$&")));
  } catch (error) {
    vscode.window.showErrorMessage(error.message);
  }
}

const diagnostics = vscode.languages.createDiagnosticCollection("consentui");
async function reviewFile() {
  const editor = vscode.window.activeTextEditor;
  if (!editor) return vscode.window.showWarningMessage("Open a file first.");
  const { reviewIntegration } = await lib;
  try {
    const report = reviewIntegration(editor.document.getText());
    diagnostics.set(editor.document.uri, report.findings.map((f) => {
      const d = new vscode.Diagnostic(new vscode.Range(0, 0, 0, 0), `ConsentUI ${f.code}${f.vendor ? `: ${f.vendor}` : ""}`, f.severity === "review" ? vscode.DiagnosticSeverity.Warning : vscode.DiagnosticSeverity.Information);
      d.source = "consentui";
      return d;
    }));
    vscode.window.showInformationMessage(`ConsentUI review: ${report.result} (${report.findings.length} findings). ${report.note}`);
  } catch (error) {
    vscode.window.showErrorMessage(error.message);
  }
}

exports.activate = (context) => {
  context.subscriptions.push(
    diagnostics,
    vscode.commands.registerCommand("consentui.insertSnippet", insertSnippet),
    vscode.commands.registerCommand("consentui.reviewFile", reviewFile),
  );
};
exports.deactivate = () => {};
exports.frameworkFor = frameworkFor;
