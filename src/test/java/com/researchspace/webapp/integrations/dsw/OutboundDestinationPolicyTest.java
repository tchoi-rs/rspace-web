package com.researchspace.webapp.integrations.dsw;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;

import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;
import java.io.IOException;
import java.net.Inet6Address;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.URI;
import java.net.UnknownHostException;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpHeaders;
import org.springframework.http.ResponseEntity;

class OutboundDestinationPolicyTest {

  private final List<HttpServer> servers = new ArrayList<>();

  @AfterEach
  void stopServers() {
    servers.forEach(server -> server.stop(0));
  }

  @Test
  void rejectsPrivateIpv4Ipv6MappedAndMalformedDestinations() throws Exception {
    for (String address :
        List.of(
            "0.0.0.0",
            "10.12.0.8",
            "127.0.0.1",
            "169.254.1.1",
            "224.0.0.1",
            "240.0.0.1",
            "fc00::1",
            "fe80::1",
            "ff02::1",
            "::",
            "::1",
            "2001:db8::1",
            "::ffff:127.0.0.1")) {
      OutboundDestinationPolicy policy = policyForAddress(address, "");
      assertThrows(
          IllegalArgumentException.class,
          () -> policy.validate("https://destination.test/"),
          address);
    }

    OutboundDestinationPolicy publicPolicy = policyForAddress("8.8.8.8", "");
    assertThrows(
        IllegalArgumentException.class,
        () -> publicPolicy.validate("https://user:password@destination.test/"));
    assertThrows(IllegalArgumentException.class, () -> publicPolicy.validate("file:///etc/passwd"));
    assertThrows(IllegalArgumentException.class, () -> publicPolicy.validate("https://bad host/"));
    assertThrows(
        IllegalArgumentException.class, () -> publicPolicy.validate("https://destination.test:"));

    InetAddress publicAddress = InetAddress.getByName("8.8.8.8");
    InetAddress privateAddress = InetAddress.getByName("10.12.0.8");
    OutboundDestinationPolicy mixedAnswers =
        new OutboundDestinationPolicy(
            "", host -> new InetAddress[] {publicAddress, privateAddress});
    assertThrows(
        IllegalArgumentException.class, () -> mixedAnswers.validate("https://destination.test/"));
  }

  @Test
  void permitsOnPremAddressesOnlyWhenExactHostOrCidrIsAllowlisted() throws Exception {
    OutboundDestinationPolicy denied = policyForAddress("10.12.4.7", "");
    assertThrows(IllegalArgumentException.class, () -> denied.validate("https://onprem.test/"));

    OutboundDestinationPolicy exactHost = policyForAddress("10.12.4.7", "onprem.test");
    assertEquals(URI.create("https://onprem.test/"), exactHost.validate("https://onprem.test/"));

    OutboundDestinationPolicy cidr = policyForAddress("10.12.4.7", "10.12.0.0/20");
    assertEquals(URI.create("https://onprem.test/"), cidr.validate("https://onprem.test/"));

    OutboundDestinationPolicy outsideCidr = policyForAddress("10.12.20.7", "10.12.0.0/20");
    assertThrows(
        IllegalArgumentException.class, () -> outsideCidr.validate("https://onprem.test/"));
  }

  @Test
  void pinsTheValidatedDnsAnswerInsteadOfResolvingAgainForTheConnection() throws Exception {
    AtomicInteger lookups = new AtomicInteger();
    HttpServer server = server(exchange -> respond(exchange, 200, "ok"));
    InetAddress loopback = InetAddress.getByAddress(new byte[] {127, 0, 0, 1});
    OutboundDestinationPolicy policy =
        new OutboundDestinationPolicy(
            "rebind.test",
            host -> {
              if (lookups.incrementAndGet() == 1) {
                return new InetAddress[] {loopback};
              }
              throw new UnknownHostException("DNS answer changed after validation");
            });

    ResponseEntity<byte[]> response =
        policy.get(
            URI.create("http://rebind.test:" + server.getAddress().getPort() + "/"),
            new HttpHeaders());

    assertEquals(200, response.getStatusCode().value());
    assertEquals(1, lookups.get());
  }

  @Test
  void followsSameOriginRedirectsAndKeepsTheBearerHeaderOnThatOrigin() throws Exception {
    AtomicInteger requests = new AtomicInteger();
    List<String> authorizationHeaders = new ArrayList<>();
    HttpServer server =
        server(
            exchange -> {
              requests.incrementAndGet();
              authorizationHeaders.add(exchange.getRequestHeaders().getFirst("Authorization"));
              if ("/start".equals(exchange.getRequestURI().getPath())) {
                exchange.getResponseHeaders().add("Location", "/finish");
                respond(exchange, 302, "");
              } else {
                respond(exchange, 200, "done");
              }
            });
    OutboundDestinationPolicy policy = policyForAddress("127.0.0.1", "fixture.test");
    HttpHeaders headers = new HttpHeaders();
    headers.setBearerAuth("secret-token");

    ResponseEntity<byte[]> response =
        policy.get(
            URI.create("http://fixture.test:" + server.getAddress().getPort() + "/start"), headers);

    assertEquals(200, response.getStatusCode().value());
    assertEquals(2, requests.get());
    assertEquals(List.of("Bearer secret-token", "Bearer secret-token"), authorizationHeaders);
  }

  @Test
  void rejectsCrossOriginRedirectBeforeSendingAnotherRequestOrBearerToken() throws Exception {
    AtomicInteger targetRequests = new AtomicInteger();
    HttpServer target =
        server(
            exchange -> {
              targetRequests.incrementAndGet();
              respond(exchange, 200, "unexpected");
            });
    HttpServer source =
        server(
            exchange -> {
              exchange
                  .getResponseHeaders()
                  .add(
                      "Location",
                      "http://fixture.test:" + target.getAddress().getPort() + "/collect");
              respond(exchange, 302, "");
            });
    OutboundDestinationPolicy policy = policyForAddress("127.0.0.1", "fixture.test");
    HttpHeaders headers = new HttpHeaders();
    headers.setBearerAuth("secret-token");

    assertThrows(
        IllegalArgumentException.class,
        () ->
            policy.get(
                URI.create("http://fixture.test:" + source.getAddress().getPort() + "/start"),
                headers));

    assertEquals(0, targetRequests.get());
  }

  @Test
  void followsAtMostFiveRedirects() throws Exception {
    AtomicInteger requests = new AtomicInteger();
    HttpServer server =
        server(
            exchange -> {
              int current = requests.incrementAndGet();
              if (current <= 6) {
                exchange.getResponseHeaders().add("Location", "/" + current);
                respond(exchange, 302, "");
              } else {
                respond(exchange, 200, "done");
              }
            });
    OutboundDestinationPolicy policy = policyForAddress("127.0.0.1", "fixture.test");

    assertThrows(
        IllegalArgumentException.class,
        () ->
            policy.get(
                URI.create("http://fixture.test:" + server.getAddress().getPort() + "/start"),
                new HttpHeaders()));

    assertEquals(6, requests.get());
  }

  private OutboundDestinationPolicy policyForAddress(String address, String allowlist)
      throws UnknownHostException {
    InetAddress resolved;
    if ("::ffff:127.0.0.1".equals(address)) {
      byte[] mappedAddress = new byte[16];
      mappedAddress[10] = (byte) 0xff;
      mappedAddress[11] = (byte) 0xff;
      mappedAddress[12] = 127;
      mappedAddress[15] = 1;
      resolved = Inet6Address.getByAddress(null, mappedAddress, -1);
    } else {
      resolved = InetAddress.getByName(address);
    }
    return new OutboundDestinationPolicy(allowlist, host -> new InetAddress[] {resolved});
  }

  private HttpServer server(com.sun.net.httpserver.HttpHandler handler) throws IOException {
    HttpServer server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
    server.createContext("/", handler);
    server.start();
    servers.add(server);
    return server;
  }

  private static void respond(HttpExchange exchange, int status, String body) throws IOException {
    byte[] bytes = body.getBytes(java.nio.charset.StandardCharsets.UTF_8);
    exchange.sendResponseHeaders(status, bytes.length);
    try (var output = exchange.getResponseBody()) {
      output.write(bytes);
    }
  }
}
