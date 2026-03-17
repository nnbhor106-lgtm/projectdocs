// ── API SERVICE ─────────────────────────────────────────
// All calls to FastAPI backend go through here

const BASE = import.meta.env.VITE_API_URL || 'http://localhost:8000'

function getToken() {
  return localStorage.getItem('pd_token')
}

async function req(method, path, body = null) {
  const headers = { 'Content-Type': 'application/json' }
  const token = getToken()
  if (token) headers['Authorization'] = `Bearer ${token}`

  const res = await fetch(`${BASE}${path}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : null,
  })

  if (res.status === 401) {
    localStorage.removeItem('pd_token')
    localStorage.removeItem('pd_user')
    window.location.reload()
    return
  }

  const data = await res.json()
  if (!res.ok) throw new Error(data.detail || 'Request failed')
  return data
}

export const api = {
  // Auth
  login:    (email, password)  => req('POST', '/auth/login',    { email, password }),
  register: (data)             => req('POST', '/auth/register', data),
  me:       ()                 => req('GET',  '/auth/me'),

  // Dashboard
  dashboard: () => req('GET', '/dashboard'),

  // Projects
  getProjects:    ()         => req('GET',    '/projects'),
  getProject:     (id)       => req('GET',    `/projects/${id}`),
  createProject:  (data)     => req('POST',   '/projects',       data),
  updateProject:  (id, data) => req('PUT',    `/projects/${id}`, data),
  deleteProject:  (id)       => req('DELETE', `/projects/${id}`),

  // Documents (forms)
  getDocs:    (pid)              => req('GET',  `/projects/${pid}/documents`),
  saveDoc:    (pid, data)        => req('POST', `/projects/${pid}/documents`, data),
  getDocVers: (pid, phase, did)  => req('GET',  `/projects/${pid}/documents/${phase}/${did}`),

  // Table rows
  getRows:   (pid, phase, did)        => req('GET',    `/projects/${pid}/rows/${phase}/${did}`),
  addRow:    (pid, data)              => req('POST',   `/projects/${pid}/rows`, data),
  updateRow: (pid, rowId, data)       => req('PUT',    `/projects/${pid}/rows/${rowId}`, data),
  deleteRow: (pid, rowId)             => req('DELETE', `/projects/${pid}/rows/${rowId}`),

  // UAT
  getUAT:    (pid)        => req('GET',    `/projects/${pid}/uat`),
  addUAT:    (pid, data)  => req('POST',   `/projects/${pid}/uat`,           data),
  updateUAT: (pid, id, d) => req('PUT',    `/projects/${pid}/uat/${id}`,     d),
  deleteUAT: (pid, id)    => req('DELETE', `/projects/${pid}/uat/${id}`),

  // Assets
  getAssets:    (pid)        => req('GET',    `/projects/${pid}/assets`),
  addAsset:     (pid, data)  => req('POST',   `/projects/${pid}/assets`,          data),
  updateAsset:  (pid, id, d) => req('PUT',    `/projects/${pid}/assets/${id}`,    d),
  deleteAsset:  (pid, id)    => req('DELETE', `/projects/${pid}/assets/${id}`),

  // Users
  getUsers:   ()             => req('GET',    '/users'),
  updateUser: (id, data)     => req('PUT',    `/users/${id}`, data),
  deleteUser: (id)           => req('DELETE', `/users/${id}`),

  // File upload
  uploadFile: async (file) => {
    const fd = new FormData()
    fd.append('file', file)
    const res = await fetch(`${BASE}/upload`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${getToken()}` },
      body: fd,
    })
    if (!res.ok) throw new Error('Upload failed')
    return res.json()
  },
}
