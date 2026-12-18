function storedArray(key) {
  try {
    const items = JSON.parse(localStorage[key] || '[]')
    return Array.isArray(items) ? items : []
  } catch {
    return []
  }
}

export { storedArray }
