// "Copiar protocolo" button. When the browser refuses the clipboard (plain http outside localhost,
// permission denied), the code is selected instead and the person is told how to copy it.

function selectContents(element) {
  const selection = window.getSelection();
  selection.removeAllRanges();
  const range = document.createRange();
  range.selectNodeContents(element);
  selection.addRange(range);
}

/** Copies the text of `codeElement` when `button` is clicked; feedback goes to `statusElement`. */
export function setupCopyButton(button, codeElement, statusElement) {
  button.addEventListener('click', async () => {
    const text = codeElement.textContent.trim();
    try {
      if (!navigator.clipboard) throw new Error('clipboard unavailable');
      await navigator.clipboard.writeText(text);
      statusElement.textContent = `Protocolo ${text} copiado.`;
    } catch {
      selectContents(codeElement);
      statusElement.textContent = 'Não foi possível copiar automaticamente: o protocolo ficou selecionado, é só copiar.';
    }
  });
}
