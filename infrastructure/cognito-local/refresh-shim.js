// Delante de cognito-local: le añade GetTokensFromRefreshToken, que no
// implementa (responde 500 «Unsupported x-amz-target») y es con lo que Amplify
// 6.22 renueva los tokens. Sin esto, la sesión de las SPAs muere al caducar el
// access token. La traduce a InitiateAuth con REFRESH_TOKEN_AUTH, que devuelve
// el mismo AuthenticationResult; todo lo demás pasa tal cual.
//
// Arranca cognito-local como hijo en 127.0.0.1:INNER_PORT y ocupa el puerto
// público. El issuer de los tokens no cambia: lo fija config.json.
const http = require('node:http')
const { spawn } = require('node:child_process')

const PORT = Number(process.env.PORT || 9229)
const HOST = process.env.HOST || '0.0.0.0'
const INNER_PORT = PORT + 1
const PREFIX = 'AWSCognitoIdentityProviderService.'

const child = spawn('node', ['/app/start.js'], {
  stdio: 'inherit',
  env: { ...process.env, HOST: '127.0.0.1', PORT: String(INNER_PORT) },
})
child.on('exit', (code, signal) => process.exit(code ?? (signal ? 1 : 0)))
for (const sig of ['SIGTERM', 'SIGINT']) process.on(sig, () => child.kill(sig))

function translate(body) {
  const req = JSON.parse(body)
  return JSON.stringify({
    AuthFlow: 'REFRESH_TOKEN_AUTH',
    ClientId: req.ClientId,
    AuthParameters: {
      REFRESH_TOKEN: req.RefreshToken,
      ...(req.DeviceKey && { DEVICE_KEY: req.DeviceKey }),
    },
    ClientMetadata: req.ClientMetadata,
  })
}

function forward(req, res, headers, body) {
  const upstream = http.request(
    { host: '127.0.0.1', port: INNER_PORT, method: req.method, path: req.url, headers },
    (up) => {
      res.writeHead(up.statusCode, up.headers)
      up.pipe(res)
    },
  )
  upstream.on('error', (err) => {
    if (!res.headersSent) res.writeHead(502, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ message: `cognito-local no responde: ${err.message}` }))
  })
  if (body === undefined) req.pipe(upstream)
  else upstream.end(body)
}

http
  .createServer((req, res) => {
    if (req.headers['x-amz-target'] !== `${PREFIX}GetTokensFromRefreshToken`) {
      return forward(req, res, req.headers)
    }
    const chunks = []
    req.on('data', (c) => chunks.push(c))
    req.on('end', () => {
      let body
      try {
        body = translate(Buffer.concat(chunks).toString('utf8'))
      } catch {
        res.writeHead(400, { 'content-type': 'application/x-amz-json-1.1' })
        return res.end(JSON.stringify({ __type: 'InvalidParameterException', message: 'Invalid JSON body' }))
      }
      const headers = { ...req.headers, 'x-amz-target': `${PREFIX}InitiateAuth` }
      delete headers['transfer-encoding']
      headers['content-length'] = String(Buffer.byteLength(body))
      forward(req, res, headers, body)
    })
  })
  .listen(PORT, HOST)
