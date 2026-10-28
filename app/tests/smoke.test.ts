import { describe, expect, it } from 'vitest'

// SMOKE_URL apunta al servidor levantado (make tests lo pasa). Sin él, se omite.
const url = process.env.SMOKE_URL

describe.skipIf(!url)('smoke', () => {
  it('sirve la página con el contenedor de React', async () => {
    const res = await fetch(url!)
    // roto a propósito para la prueba del #5
    expect(res.status).toBe(201)
    expect(await res.text()).toContain('<div id="root">')
  })
})
