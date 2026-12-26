export type ToastTone = 'success' | 'error' | 'info'

export interface ToastPayload {
  id: number
  tone: ToastTone
  title?: string
  message: string
}

type Listener = (toast: ToastPayload) => void

const listeners = new Set<Listener>()
let urutan = 0

export function subscribeToast(listener: Listener): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function pushToast(message: string, tone: ToastTone = 'info', title?: string): number {
  const toast: ToastPayload = { id: ++urutan, tone, message, title }
  for (const listener of listeners) listener(toast)
  return toast.id
}

export const toast = {
  success: (message: string, title?: string) => pushToast(message, 'success', title),
  error: (message: string, title?: string) => pushToast(message, 'error', title),
  info: (message: string, title?: string) => pushToast(message, 'info', title),
}
