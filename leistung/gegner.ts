export interface Ports {
  target: number
  http: number
  https: number
}

const frame = (folder: string, http: string) => `daemon off;
worker_processes 1;
worker_rlimit_nofile 20000;
pcre_jit on;
pid ${folder}/nginx.pid;
error_log ${folder}/error.log crit;
events { worker_connections 9000; }
http {
  sendfile on;
  tcp_nopush on;
  tcp_nodelay on;
  keepalive_requests 100000000;
  proxy_http_version 1.1;
  proxy_temp_path ${folder}/proxy;
  client_body_temp_path ${folder}/body;
  fastcgi_temp_path ${folder}/fastcgi;
  uwsgi_temp_path ${folder}/uwsgi;
  scgi_temp_path ${folder}/scgi;
${http
  .trim()
  .split('\n')
  .map((line) => `  ${line}`)
  .join('\n')}
}
`

const listen = ({ http, https }: Ports, folder: string) => `listen 127.0.0.1:${http} backlog=4096;
  listen 127.0.0.1:${https} ssl backlog=4096;
  http2 on;
  server_name app.example.com;
  ssl_certificate ${folder}/certificate.pem;
  ssl_certificate_key ${folder}/certificate.pem;`

export const bareHaproxy = (folder: string, { target, http, https }: Ports, hotMemory: number) => `global
  tune.bufsize 32768
  tune.memory.hot-size ${hotMemory}
  ssl-default-bind-options ssl-min-ver TLSv1.2
defaults
  mode http
  timeout connect 5s
  timeout client 60s
  timeout server 60s
  http-reuse always
  option forwardfor
  option splice-auto
frontend entry
  bind 127.0.0.1:${http}
  bind 127.0.0.1:${https} ssl crt ${folder}/certificate.pem alpn h2,http/1.1
  default_backend target
backend target
  server one 127.0.0.1:${target}
`

export const tunedNginx = (folder: string, ports: Ports) =>
  frame(
    folder,
    `access_log off;
proxy_set_header Connection "";
proxy_set_header Host $host;
proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
proxy_set_header X-Forwarded-Proto $scheme;
proxy_buffers 8 16k;
proxy_buffer_size 16k;
ssl_protocols TLSv1.2 TLSv1.3;
upstream target { server 127.0.0.1:${ports.target}; keepalive 512; keepalive_requests 100000000; }
server {
  ${listen(ports, folder)}
  location / { proxy_pass http://target; }
}`,
  )

export const managerNginx = (folder: string, ports: Ports) =>
  frame(
    folder,
    `server_tokens off;
keepalive_timeout 90s;
proxy_connect_timeout 90s;
proxy_send_timeout 90s;
proxy_read_timeout 90s;
ssl_prefer_server_ciphers on;
gzip on;
client_max_body_size 2000m;
server_names_hash_bucket_size 1024;
proxy_set_header X-Forwarded-Scheme $scheme;
proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
proxy_set_header Accept-Encoding "";
proxy_cache off;
log_format proxy '[$time_local] $upstream_cache_status $upstream_status $status - $request_method $scheme $host "$request_uri" [Client $remote_addr] [Length $body_bytes_sent] [Gzip $gzip_ratio] [Sent-to $server] "$http_user_agent" "$http_referer"';
set_real_ip_from 10.0.0.0/8;
set_real_ip_from 172.16.0.0/12;
set_real_ip_from 192.168.0.0/16;
real_ip_header X-Real-IP;
real_ip_recursive on;
map "$host|$http_host" $forward_host {
  "~*^(?<fwd_name>[^|]+)\\|\\k<fwd_name>(?<fwd_port>:[0-9]+)$" "$host$fwd_port";
  default $host;
}
map $http_x_forwarded_proto $x_forwarded_proto { "http" "http"; "https" "https"; default $scheme; }
map $http_x_forwarded_scheme $x_forwarded_scheme { "http" "http"; "https" "https"; default $scheme; }
server {
  set $forward_scheme http;
  set $server "127.0.0.1";
  set $port ${ports.target};
  ${listen(ports, folder)}
  ssl_session_timeout 5m;
  ssl_session_cache shared:SSL:50m;
  ssl_protocols TLSv1.2 TLSv1.3;
  ssl_ciphers ECDHE-ECDSA-AES128-GCM-SHA256:ECDHE-RSA-AES128-GCM-SHA256:ECDHE-ECDSA-AES256-GCM-SHA384:ECDHE-RSA-AES256-GCM-SHA384:ECDHE-ECDSA-CHACHA20-POLY1305:ECDHE-RSA-CHACHA20-POLY1305:DHE-RSA-AES128-GCM-SHA256:DHE-RSA-AES256-GCM-SHA384;
  ssl_prefer_server_ciphers off;
  access_log ${folder}/access.log proxy;
  error_log ${folder}/error.log warn;
  location / {
    add_header X-Served-By $host;
    proxy_set_header Host $forward_host;
    proxy_set_header X-Forwarded-Scheme $x_forwarded_scheme;
    proxy_set_header X-Forwarded-Proto $x_forwarded_proto;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_pass $forward_scheme://$server:$port$request_uri;
  }
}`,
  )
