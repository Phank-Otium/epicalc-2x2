// Permite abrir el panel lateral haciendo clic directo en el ícono de la extensión
chrome.sidePanel
  .setPanelBehavior({ openPanelOnActionClick: true })
  .catch((error) => console.error(error));