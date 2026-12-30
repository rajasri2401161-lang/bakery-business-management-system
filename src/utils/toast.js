export const toast = (message, type = 'success') => {
  window.dispatchEvent(new CustomEvent('bakery-toast', { detail: { message, type, id: Date.now() + Math.random() } }))
}
export const toastError = (message) => toast(message, 'error')
