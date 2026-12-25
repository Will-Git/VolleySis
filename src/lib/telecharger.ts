export function telecharger(b: Blob, nom: string) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(b)
  a.download = nom.replace(/[\\/:*?"<>|]+/g, '-')
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 60_000)
}
