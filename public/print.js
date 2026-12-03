document.addEventListener('click', (event) => {
  const action = event.target.closest('[data-print-action]')?.dataset.printAction;
  if (action === 'print') window.print();
  if (action === 'close') window.close();
});

window.addEventListener('load', () => {
  window.setTimeout(() => window.print(), 600);
});
