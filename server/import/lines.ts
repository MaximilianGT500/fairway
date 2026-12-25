const NEEDLESS = new Set(
  `access_log brotli brotli_comp_level brotli_types chunked_transfer_encoding client_body_buffer_size client_body_timeout
  client_header_buffer_size client_header_timeout client_max_body_size error_log gzip gzip_comp_level gzip_min_length gzip_proxied
  gzip_types gzip_vary http2 http2_push_preload http3 keepalive_requests keepalive_timeout large_client_header_buffers
  log_not_found proxy_buffer_size proxy_buffering proxy_buffers proxy_busy_buffers_size proxy_connect_timeout proxy_http_version
  proxy_max_temp_file_size proxy_request_buffering proxy_send_timeout proxy_socket_keepalive proxy_ssl_server_name
  proxy_ssl_session_reuse proxy_ssl_verify proxy_temp_file_write_size resolver resolver_timeout send_timeout sendfile
  server_tokens ssl_ciphers ssl_prefer_server_ciphers ssl_protocols ssl_session_cache ssl_session_tickets ssl_session_timeout
  tcp_nodelay tcp_nopush underscores_in_headers`.split(/\s+/),
)
const HEADERS = new Set(
  `add_header add_trailer charset etag expires if_modified_since more_clear_headers more_clear_input_headers more_set_headers
  more_set_input_headers proxy_cache proxy_cache_bypass proxy_cache_valid proxy_cookie_domain proxy_cookie_flags proxy_cookie_path
  proxy_hide_header proxy_ignore_headers proxy_no_cache proxy_pass_header proxy_redirect proxy_set_header`.split(/\s+/),
)
const SENT_ANYWAY = new Set(
  `accept-encoding connection host range if-range upgrade x-forwarded-for x-forwarded-host x-forwarded-port x-forwarded-proto
  x-forwarded-scheme x-forwarded-server x-real-ip`.split(/\s+/),
)
const UNITS: Record<string, number> = { ms: 0.001, '': 1, s: 1, m: 60, h: 3600, d: 86_400 }
const PATIENCE = 180

export interface Lines {
  headers: string[]
  foreign: string[]
  longest: number
}

export function statementsIn(text: string): string[] {
  const statements: string[] = []
  let current = ''
  let quote = ''
  let depth = 0
  const close = () => {
    const statement = current.replace(/\s+/g, ' ').trim()
    if (statement !== '') statements.push(statement)
    current = ''
  }
  for (let at = 0; at < text.length; at += 1) {
    const sign = text[at]!
    if (quote) {
      if (sign === '\\') current += sign + (text[(at += 1)] ?? '')
      else {
        current += sign
        if (sign === quote) quote = ''
      }
    } else if (sign === '#' && /^$|\s|[;{}]$/.test(current.at(-1) ?? '')) {
      const end = text.indexOf('\n', at)
      at = end < 0 ? text.length : end
      current += ' '
    } else if (sign === '"' || sign === "'") {
      quote = sign
      current += sign
    } else if (sign === '{') {
      depth += 1
      current += sign
    } else if (sign === '}') {
      depth -= 1
      current += sign
      if (depth <= 0) close()
    } else if (sign === ';' && depth === 0) close()
    else current += sign
  }
  close()
  return statements
}

export function weigh(text: string): Lines {
  const lines: Lines = { headers: [], foreign: [], longest: 0 }
  for (const statement of statementsIn(text)) {
    const [name = '', value = '', extra = ''] = statement.split(' ')
    if (name === 'proxy_read_timeout') {
      const [, amount = '', unit = ''] = /^(\d+)(ms|s|m|h|d)?$/.exec(value) ?? []
      const seconds = Number(amount) * (UNITS[unit] ?? 1)
      if (seconds > PATIENCE) lines.longest = Math.max(lines.longest, seconds)
    } else if (name === 'proxy_set_header' && SENT_ANYWAY.has(value.toLowerCase()) && extra !== '') continue
    else if (name === 'proxy_redirect' && value === 'off') continue
    else if (HEADERS.has(name)) lines.headers.push(statement)
    else if (!NEEDLESS.has(name)) lines.foreign.push(statement)
  }
  return lines
}
