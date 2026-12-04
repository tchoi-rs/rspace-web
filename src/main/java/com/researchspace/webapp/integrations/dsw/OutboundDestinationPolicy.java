package com.researchspace.webapp.integrations.dsw;

import java.io.IOException;
import java.net.IDN;
import java.net.InetAddress;
import java.net.URI;
import java.net.UnknownHostException;
import java.util.Arrays;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.stream.Collectors;
import org.apache.hc.client5.http.DnsResolver;
import org.apache.hc.client5.http.impl.classic.CloseableHttpClient;
import org.apache.hc.client5.http.impl.classic.HttpClients;
import org.apache.hc.client5.http.impl.io.PoolingHttpClientConnectionManager;
import org.apache.hc.client5.http.impl.io.PoolingHttpClientConnectionManagerBuilder;
import org.springframework.http.HttpEntity;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpMethod;
import org.springframework.http.ResponseEntity;
import org.springframework.http.client.HttpComponentsClientHttpRequestFactory;
import org.springframework.web.client.ResourceAccessException;
import org.springframework.web.client.RestTemplate;

/** Validates DSW destinations and pins the validated DNS answers for each HTTP request. */
public class OutboundDestinationPolicy {

  private static final int MAX_REDIRECTS = 5;
  private static final List<Cidr> RESERVED_NETWORKS =
      Arrays.asList(
          Cidr.parse("0.0.0.0/8"),
          Cidr.parse("100.64.0.0/10"),
          Cidr.parse("192.0.0.0/24"),
          Cidr.parse("192.0.2.0/24"),
          Cidr.parse("192.88.99.0/24"),
          Cidr.parse("198.18.0.0/15"),
          Cidr.parse("198.51.100.0/24"),
          Cidr.parse("203.0.113.0/24"),
          Cidr.parse("240.0.0.0/4"),
          Cidr.parse("::/96"),
          Cidr.parse("100::/64"),
          Cidr.parse("64:ff9b::/96"),
          Cidr.parse("64:ff9b:1::/48"),
          Cidr.parse("2001::/23"),
          Cidr.parse("2001:db8::/32"),
          Cidr.parse("2002::/16"),
          Cidr.parse("3fff::/20"),
          Cidr.parse("fc00::/7"));

  private final Set<String> allowedHosts;
  private final List<Cidr> allowedNetworks;
  private final AddressResolver addressResolver;

  public OutboundDestinationPolicy(String allowlist) {
    this(allowlist, InetAddress::getAllByName);
  }

  OutboundDestinationPolicy(String allowlist, AddressResolver addressResolver) {
    this.addressResolver = addressResolver;
    List<String> entries =
        allowlist == null || allowlist.isBlank()
            ? List.of()
            : Arrays.stream(allowlist.split(","))
                .map(String::trim)
                .filter(s -> !s.isEmpty())
                .toList();
    this.allowedHosts =
        entries.stream()
            .filter(entry -> !entry.contains("/"))
            .map(OutboundDestinationPolicy::normalizeHost)
            .collect(Collectors.toUnmodifiableSet());
    this.allowedNetworks =
        entries.stream().filter(entry -> entry.contains("/")).map(Cidr::parse).toList();
  }

  /** Validates a URL without making a request. Used when a DSW server is saved. */
  public URI validate(String value) {
    if (value == null || value.isBlank()) {
      throw new IllegalArgumentException("DSW URL must not be blank");
    }
    try {
      return validate(URI.create(value));
    } catch (IllegalArgumentException e) {
      throw new IllegalArgumentException("Invalid or disallowed DSW server URL", e);
    }
  }

  /** Validates a URL without making a request. */
  public URI validate(URI uri) {
    validateDestination(uri);
    return uri;
  }

  /** Issues a GET and manually follows only bounded, same-origin redirects. */
  public ResponseEntity<byte[]> get(URI initialUri, HttpHeaders headers) {
    Destination initial = validateDestination(initialUri);
    URI currentUri = initial.uri();
    Destination current = initial;
    int redirects = 0;
    while (true) {
      if (!initial.origin().equals(current.origin())) {
        throw new IllegalArgumentException("DSW redirects must retain the original origin");
      }

      ResponseEntity<byte[]> response = executePinned(current, headers);
      String location = response.getHeaders().getFirst(HttpHeaders.LOCATION);
      if (!isRedirect(response.getStatusCode().value()) || location == null) {
        return response;
      }
      if (redirects >= MAX_REDIRECTS) {
        throw new IllegalArgumentException("DSW server exceeded the redirect limit");
      }

      URI nextUri;
      try {
        nextUri = currentUri.resolve(URI.create(location));
      } catch (IllegalArgumentException e) {
        throw new IllegalArgumentException("DSW server returned an invalid redirect", e);
      }
      Destination next = validateDestination(nextUri);
      if ("https".equalsIgnoreCase(currentUri.getScheme())
          && "http".equalsIgnoreCase(nextUri.getScheme())) {
        throw new IllegalArgumentException("DSW redirects cannot downgrade HTTPS to HTTP");
      }
      if (!initial.origin().equals(next.origin())) {
        throw new IllegalArgumentException("DSW redirects must retain the original origin");
      }
      currentUri = nextUri;
      current = next;
      redirects++;
    }
  }

  private ResponseEntity<byte[]> executePinned(Destination destination, HttpHeaders headers) {
    DnsResolver resolver =
        new DnsResolver() {
          @Override
          public InetAddress[] resolve(String host) throws UnknownHostException {
            if (!destination.host().equals(normalizeHost(host))) {
              throw new UnknownHostException("Unvalidated host requested: " + host);
            }
            return destination.addresses().clone();
          }

          @Override
          public String resolveCanonicalHostname(String host) {
            return host;
          }
        };

    PoolingHttpClientConnectionManager manager =
        PoolingHttpClientConnectionManagerBuilder.create().setDnsResolver(resolver).build();
    try (CloseableHttpClient client =
        HttpClients.custom()
            .setConnectionManager(manager)
            .disableRedirectHandling()
            .disableAutomaticRetries()
            .build()) {
      RestTemplate restTemplate =
          new RestTemplate(new HttpComponentsClientHttpRequestFactory(client));
      return restTemplate.exchange(
          destination.uri(), HttpMethod.GET, new HttpEntity<>(headers), byte[].class);
    } catch (IOException e) {
      throw new ResourceAccessException("Unable to close DSW HTTP client", e);
    }
  }

  private Destination validateDestination(URI uri) {
    if (uri == null
        || uri.getRawAuthority() == null
        || uri.getRawAuthority().endsWith(":")
        || uri.getRawUserInfo() != null
        || uri.getRawFragment() != null) {
      throw new IllegalArgumentException("DSW URL must not contain user info or a fragment");
    }
    String scheme = uri.getScheme();
    if (scheme == null || !(scheme.equalsIgnoreCase("http") || scheme.equalsIgnoreCase("https"))) {
      throw new IllegalArgumentException("DSW URL must use HTTP or HTTPS");
    }
    if (uri.getPort() == 0 || uri.getPort() > 65535) {
      throw new IllegalArgumentException("DSW URL has an invalid port");
    }
    String rawHost = uri.getHost();
    String host = normalizeHost(rawHost);
    int effectivePort = uri.getPort() >= 0 ? uri.getPort() : defaultPort(scheme);
    InetAddress[] addresses;
    try {
      addresses = resolve(rawHost);
    } catch (UnknownHostException e) {
      throw new IllegalArgumentException("DSW URL host could not be resolved", e);
    }
    if (addresses.length == 0) {
      throw new IllegalArgumentException("DSW URL host has no addresses");
    }
    for (int i = 0; i < addresses.length; i++) {
      addresses[i] = normalizeAddress(addresses[i]);
      if (!isAllowed(host, addresses[i])) {
        throw new IllegalArgumentException("DSW URL resolves to a disallowed network address");
      }
    }
    return new Destination(uri, host, effectivePort, addresses);
  }

  private InetAddress[] resolve(String host) throws UnknownHostException {
    String unbracketed =
        host.startsWith("[") && host.endsWith("]") ? host.substring(1, host.length() - 1) : host;
    if (unbracketed.indexOf(':') >= 0 || isIpv4Literal(unbracketed)) {
      return new InetAddress[] {parseNumericAddress(unbracketed)};
    }
    return Arrays.stream(addressResolver.resolve(normalizeHost(host)))
        .map(OutboundDestinationPolicy::normalizeAddress)
        .toArray(InetAddress[]::new);
  }

  private boolean isAllowed(String host, InetAddress address) {
    if (allowedHosts.contains(host)) {
      return true;
    }
    if (address.isAnyLocalAddress()
        || address.isLoopbackAddress()
        || address.isLinkLocalAddress()
        || address.isSiteLocalAddress()
        || address.isMulticastAddress()
        || RESERVED_NETWORKS.stream().anyMatch(network -> network.contains(address))) {
      return allowedNetworks.stream().anyMatch(network -> network.contains(address));
    }
    return true;
  }

  private static boolean isRedirect(int status) {
    return status == 300
        || status == 301
        || status == 302
        || status == 303
        || status == 307
        || status == 308;
  }

  private static int defaultPort(String scheme) {
    return "https".equalsIgnoreCase(scheme) ? 443 : 80;
  }

  private static boolean isIpv4Literal(String host) {
    return host.matches("[0-9.]+") && host.indexOf('.') >= 0;
  }

  private static InetAddress parseNumericAddress(String host) {
    if (host.indexOf('%') >= 0 || !(host.indexOf(':') >= 0 || isIpv4Literal(host))) {
      throw new IllegalArgumentException("Malformed IP address");
    }
    try {
      InetAddress address = InetAddress.getByName(host);
      if (isIpv4Literal(host) && address.getAddress().length != 4) {
        throw new IllegalArgumentException("Malformed IPv4 address");
      }
      return normalizeAddress(address);
    } catch (UnknownHostException e) {
      throw new IllegalArgumentException("Malformed IP address", e);
    }
  }

  private static InetAddress normalizeAddress(InetAddress address) {
    byte[] bytes = address.getAddress();
    if (bytes.length == 16
        && allZero(bytes, 0, 10)
        && bytes[10] == (byte) 0xff
        && bytes[11] == (byte) 0xff) {
      try {
        return InetAddress.getByAddress(Arrays.copyOfRange(bytes, 12, 16));
      } catch (UnknownHostException impossible) {
        throw new IllegalArgumentException("Malformed IPv4-mapped IPv6 address", impossible);
      }
    }
    return address;
  }

  private static boolean allZero(byte[] bytes, int start, int end) {
    for (int i = start; i < end; i++) {
      if (bytes[i] != 0) {
        return false;
      }
    }
    return true;
  }

  private static String normalizeHost(String host) {
    if (host == null || host.isBlank()) {
      throw new IllegalArgumentException("DSW URL must have a valid host");
    }
    String unbracketed =
        host.startsWith("[") && host.endsWith("]") ? host.substring(1, host.length() - 1) : host;
    if (unbracketed.indexOf(':') >= 0) {
      if (unbracketed.indexOf('%') >= 0) {
        throw new IllegalArgumentException("Scoped IPv6 hosts are not allowed");
      }
      parseNumericAddress(unbracketed);
      return unbracketed.toLowerCase(Locale.ROOT);
    }
    String normalized =
        unbracketed.endsWith(".")
            ? unbracketed.substring(0, unbracketed.length() - 1)
            : unbracketed;
    try {
      String ascii = IDN.toASCII(normalized, IDN.USE_STD3_ASCII_RULES).toLowerCase(Locale.ROOT);
      if (ascii.isEmpty() || ascii.length() > 253) {
        throw new IllegalArgumentException("Malformed DSW host");
      }
      for (String label : ascii.split("\\.", -1)) {
        if (label.isEmpty()
            || label.length() > 63
            || label.startsWith("-")
            || label.endsWith("-")) {
          throw new IllegalArgumentException("Malformed DSW host");
        }
      }
      return ascii;
    } catch (IllegalArgumentException e) {
      throw new IllegalArgumentException("Malformed DSW host", e);
    }
  }

  private record Destination(URI uri, String host, int port, InetAddress[] addresses) {
    private Origin origin() {
      String scheme = uri.getScheme().toLowerCase(Locale.ROOT);
      return new Origin(scheme, host, port);
    }
  }

  private record Origin(String scheme, String host, int port) {}

  @FunctionalInterface
  interface AddressResolver {
    InetAddress[] resolve(String host) throws UnknownHostException;
  }

  private static final class Cidr {
    private final byte[] network;
    private final int prefixLength;

    private Cidr(byte[] network, int prefixLength) {
      this.network = network;
      this.prefixLength = prefixLength;
    }

    private static Cidr parse(String value) {
      String[] parts = value.split("/", -1);
      if (parts.length != 2) {
        throw new IllegalArgumentException("Invalid DSW allowlist CIDR: " + value);
      }
      InetAddress address = parseNumericAddress(parts[0]);
      int prefixLength;
      try {
        prefixLength = Integer.parseInt(parts[1]);
      } catch (NumberFormatException e) {
        throw new IllegalArgumentException("Invalid DSW allowlist CIDR: " + value, e);
      }
      if (prefixLength < 0 || prefixLength > address.getAddress().length * 8) {
        throw new IllegalArgumentException("Invalid DSW allowlist CIDR: " + value);
      }
      return new Cidr(address.getAddress(), prefixLength);
    }

    private boolean contains(InetAddress address) {
      byte[] candidate = normalizeAddress(address).getAddress();
      if (candidate.length != network.length) {
        return false;
      }
      int wholeBytes = prefixLength / 8;
      int remainingBits = prefixLength % 8;
      for (int i = 0; i < wholeBytes; i++) {
        if (network[i] != candidate[i]) {
          return false;
        }
      }
      if (remainingBits == 0) {
        return true;
      }
      int mask = (0xff << (8 - remainingBits)) & 0xff;
      return (Byte.toUnsignedInt(network[wholeBytes]) & mask)
          == (Byte.toUnsignedInt(candidate[wholeBytes]) & mask);
    }
  }
}
