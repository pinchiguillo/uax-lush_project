import { renderToString } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import App from './App'

describe('App', () => {
  it('renderiza el titular inicial', () => {
    expect(renderToString(<App />)).toContain('Get started')
  })
})
