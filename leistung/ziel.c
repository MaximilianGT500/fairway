#define _GNU_SOURCE
#include <arpa/inet.h>
#include <errno.h>
#include <netinet/tcp.h>
#include <signal.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/epoll.h>
#include <sys/socket.h>
#include <unistd.h>

enum { EVENTS = 512, CONNECTIONS = 65536, REQUEST_ROOM = 16384 };

static const size_t SIZES[] = {13, 1024, 10240, 102400, 1048576};
enum { KINDS = sizeof SIZES / sizeof SIZES[0] };

static char *answers[KINDS];
static size_t lengths[KINDS];

typedef struct {
  int matched;
  int kind;
  int waiting;
  size_t sent;
  int line_start;
  int path_at;
} Connection;

static Connection connections[CONNECTIONS];

static void prepare_answers(void) {
  for (int kind = 0; kind < KINDS; kind++) {
    char head[256];
    int head_length = snprintf(head, sizeof head,
                               "HTTP/1.1 200 OK\r\nServer: ziel\r\nContent-Type: application/octet-stream\r\nContent-Length: %zu\r\n\r\n",
                               SIZES[kind]);
    answers[kind] = malloc(head_length + SIZES[kind]);
    memcpy(answers[kind], head, head_length);
    for (size_t at = 0; at < SIZES[kind]; at++) answers[kind][head_length + at] = 'a' + at % 26;
    lengths[kind] = head_length + SIZES[kind];
  }
}

static void forget(int epoll, int socket) {
  epoll_ctl(epoll, EPOLL_CTL_DEL, socket, NULL);
  close(socket);
}

static int flush(int epoll, int socket) {
  Connection *connection = &connections[socket];
  while (connection->waiting > 0) {
    size_t left = lengths[connection->kind] - connection->sent;
    ssize_t written = send(socket, answers[connection->kind] + connection->sent, left, MSG_NOSIGNAL);
    if (written < 0) {
      if (errno != EAGAIN) return -1;
      struct epoll_event event = {.events = EPOLLIN | EPOLLOUT, .data.fd = socket};
      epoll_ctl(epoll, EPOLL_CTL_MOD, socket, &event);
      return 1;
    }
    connection->sent += written;
    if (connection->sent == lengths[connection->kind]) {
      connection->sent = 0;
      connection->waiting--;
    }
  }
  return 0;
}

static void count_requests(Connection *connection, const char *bytes, ssize_t length) {
  static const char END[] = "\r\n\r\n";
  for (ssize_t at = 0; at < length; at++) {
    char byte = bytes[at];
    if (connection->line_start && connection->path_at) {
      connection->kind = byte >= '0' && byte < '0' + KINDS ? byte - '0' : 0;
      connection->line_start = connection->path_at = 0;
    } else if (connection->line_start && byte == '/') {
      connection->path_at = 1;
    }
    connection->matched = byte == END[connection->matched] ? connection->matched + 1 : byte == '\r';
    if (connection->matched == 4) {
      connection->matched = 0;
      connection->waiting++;
      connection->line_start = 1;
    }
  }
}

int main(int count, char **values) {
  int port = count > 1 ? atoi(values[1]) : 9000;
  signal(SIGPIPE, SIG_IGN);
  prepare_answers();
  int listener = socket(AF_INET, SOCK_STREAM | SOCK_NONBLOCK, 0), on = 1;
  setsockopt(listener, SOL_SOCKET, SO_REUSEADDR, &on, sizeof on);
  struct sockaddr_in address = {.sin_family = AF_INET, .sin_port = htons(port), .sin_addr.s_addr = htonl(INADDR_LOOPBACK)};
  if (bind(listener, (struct sockaddr *)&address, sizeof address) || listen(listener, 4096)) {
    perror("ziel");
    return 1;
  }
  int epoll = epoll_create1(0);
  struct epoll_event event = {.events = EPOLLIN, .data.fd = listener}, events[EVENTS];
  epoll_ctl(epoll, EPOLL_CTL_ADD, listener, &event);
  static char bytes[REQUEST_ROOM];
  for (;;) {
    int ready = epoll_wait(epoll, events, EVENTS, -1);
    for (int index = 0; index < ready; index++) {
      int socket = events[index].data.fd;
      if (socket == listener) {
        int client;
        while ((client = accept4(listener, NULL, NULL, SOCK_NONBLOCK)) >= 0) {
          if (client >= CONNECTIONS) {
            close(client);
            continue;
          }
          setsockopt(client, IPPROTO_TCP, TCP_NODELAY, &on, sizeof on);
          connections[client] = (Connection){.line_start = 1};
          struct epoll_event fresh = {.events = EPOLLIN, .data.fd = client};
          epoll_ctl(epoll, EPOLL_CTL_ADD, client, &fresh);
        }
        continue;
      }
      if (events[index].events & EPOLLOUT) {
        int state = flush(epoll, socket);
        if (state < 0) {
          forget(epoll, socket);
          continue;
        }
        if (state == 0) {
          struct epoll_event calm = {.events = EPOLLIN, .data.fd = socket};
          epoll_ctl(epoll, EPOLL_CTL_MOD, socket, &calm);
        }
      }
      if (events[index].events & (EPOLLIN | EPOLLHUP | EPOLLERR)) {
        ssize_t length = recv(socket, bytes, sizeof bytes, 0);
        if (length == 0 || (length < 0 && errno != EAGAIN)) {
          forget(epoll, socket);
          continue;
        }
        if (length > 0) count_requests(&connections[socket], bytes, length);
        if (flush(epoll, socket) < 0) forget(epoll, socket);
      }
    }
  }
}
