package com.researchspace.webapp.integrations.dsw;

import static com.researchspace.service.IntegrationsHandler.DSW_APP_NAME;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.researchspace.model.EcatDocumentFile;
import com.researchspace.model.User;
import com.researchspace.model.apps.AppConfigElementSet;
import com.researchspace.model.dmps.DMPSource;
import com.researchspace.model.dmps.DMPUser;
import com.researchspace.model.dmps.DmpDto;
import com.researchspace.model.dto.IntegrationInfo;
import com.researchspace.service.DMPManager;
import com.researchspace.service.IntegrationsHandler;
import com.researchspace.service.MediaManager;
import com.researchspace.service.UserConnectionManager;
import com.researchspace.service.UserManager;
import com.researchspace.webapp.integrations.dsw.exception.DSWProjectRetrievalException;
import com.researchspace.webapp.integrations.dsw.model.DSWProject;
import com.researchspace.webapp.integrations.dsw.model.DSWProjects;
import com.researchspace.webapp.integrations.dsw.model.DSWUser;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.MalformedURLException;
import java.net.URI;
import java.net.URISyntaxException;
import java.util.Arrays;
import java.util.Collections;
import java.util.List;
import java.util.Optional;
import java.util.stream.Collectors;
import lombok.extern.slf4j.Slf4j;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.web.client.HttpClientErrorException;
import org.springframework.web.util.UriComponentsBuilder;

@Slf4j
public class DSWClient {

  public static final String DSW_URL = "DSW_URL";
  public static final String DSW_APIKEY = "DSW_APIKEY";
  public static final String DSW_ALIAS = "DSW_ALIAS";

  public static final String DSW_PATH_API = "/wizard-api/";
  public static final String DSW_PATH_PROJECTS = "/wizard/projects/";

  public static final int DSW_PROJECT_NAME_LENGTH_MAX = 255;
  public static final int DSW_PROJECT_DESCRIPTION_LENGTH_MAX = 250;
  public static final String TRUNCATION_SUFFIX = "...";

  private final OutboundDestinationPolicy destinationPolicy;
  private final UserConnectionManager source;
  private final UserManager userManager;
  private final IntegrationsHandler integrationsHandler;
  private final MediaManager mediaManager;
  private final DMPManager dmpManager;

  private final ObjectMapper mapper = new ObjectMapper();

  public DSWClient(
      UserConnectionManager userConnectionManager,
      UserManager userManager,
      IntegrationsHandler integrationsHandler,
      MediaManager mediaManager,
      DMPManager dmpManager,
      OutboundDestinationPolicy destinationPolicy) {
    this.source = userConnectionManager;
    this.userManager = userManager;
    this.integrationsHandler = integrationsHandler;
    this.mediaManager = mediaManager;
    this.dmpManager = dmpManager;
    this.destinationPolicy = destinationPolicy;
  }

  private HttpHeaders getHttpHeaders(String serverAlias, DSWConnectionConfig connCfg) {
    HttpHeaders headers = new HttpHeaders();
    headers.setAccept(Collections.singletonList(MediaType.APPLICATION_JSON));
    String apiKey = getApiKey(serverAlias);
    headers.add("Authorization", "Bearer " + apiKey);
    return headers;
  }

  private String getApiKey(String serverAlias) {
    User subject = userManager.getAuthenticatedUserInSession();
    String accessToken =
        source
            .findByUserNameProviderName(subject.getUsername(), DSW_APP_NAME, serverAlias)
            .orElseThrow(
                () ->
                    new IllegalArgumentException(
                        "No UserConnection exists for app \""
                            + DSW_APP_NAME
                            + "\" and server alias /"
                            + serverAlias
                            + "\""))
            .getAccessToken();
    return accessToken;
  }

  public JsonNode currentUser(String serverAlias, AppConfigElementSet cfg)
      throws HttpClientErrorException, URISyntaxException, MalformedURLException, IOException {
    DSWConnectionConfig connCfg = new DSWConnectionConfig(cfg);
    return getJson(
        connCfg.getRepositoryURL().get() + DSW_PATH_API + "users/current",
        getHttpHeaders(serverAlias, connCfg));
  }

  public DSWProjects getProjectsForCurrentUser(String serverAlias, AppConfigElementSet cfg)
      throws HttpClientErrorException,
          URISyntaxException,
          MalformedURLException,
          IOException,
          DSWProjectRetrievalException {
    DSWConnectionConfig connCfg = new DSWConnectionConfig(cfg);

    JsonNode currentUser = currentUser(serverAlias, cfg);
    DSWUser dswUser = null;
    try {
      dswUser = mapper.treeToValue(currentUser, DSWUser.class);
    } catch (Exception e) {
      log.warn("Error reading current user details", e);
      throw new DSWProjectRetrievalException("Error retrieving DSW user details");
    }

    JsonNode projects =
        getJson(
            connCfg.getRepositoryURL().get()
                + DSW_PATH_API
                + "projects?userUuids="
                + dswUser.getUuid(),
            getHttpHeaders(serverAlias, connCfg));
    return mapper.treeToValue(projects, DSWProjects.class);
  }

  public JsonNode getProjectsForCurrentUserJson(String serverAlias, AppConfigElementSet cfg)
      throws HttpClientErrorException,
          URISyntaxException,
          MalformedURLException,
          IOException,
          DSWProjectRetrievalException {
    DSWProjects projects = getProjectsForCurrentUser(serverAlias, cfg);
    return mapper.valueToTree(projects.getProjects());
  }

  public JsonNode importPlan(String serverAlias, AppConfigElementSet cfg, String planUuid)
      throws HttpClientErrorException,
          URISyntaxException,
          MalformedURLException,
          IOException,
          DSWProjectRetrievalException {

    // The description metadata does not come with the questionnaire, only
    // in the list of projects, so first of all we need to retrieve those.
    DSWProjects projects = getProjectsForCurrentUser(serverAlias, cfg);
    List<DSWProject> currentProjects =
        Arrays.stream(projects.getProjects())
            .filter(p -> p.getUuid().equals(planUuid))
            .collect(Collectors.toList());
    if (currentProjects.isEmpty()) {
      throw new DSWProjectRetrievalException("Cannot find project with UUID: " + planUuid);
    } else if (currentProjects.size() > 1) {
      throw new DSWProjectRetrievalException("Two many projects returned with UUID: " + planUuid);
    }

    DSWConnectionConfig connCfg = new DSWConnectionConfig(cfg);

    JsonNode plan =
        getJson(
            connCfg.getRepositoryURL().get()
                + DSW_PATH_API
                + "projects/"
                + planUuid
                + "/questionnaire",
            getHttpHeaders(serverAlias, connCfg));

    String json = plan.toString();
    InputStream is = new ByteArrayInputStream(json.getBytes());

    String projectName =
        truncateDswString(plan.get("name").textValue(), DSW_PROJECT_NAME_LENGTH_MAX);
    String projectDescription =
        truncateDswString(
            currentProjects.get(0).getDescription(), DSW_PROJECT_DESCRIPTION_LENGTH_MAX);

    try {
      EcatDocumentFile file =
          mediaManager.saveNewDMPWithDescription(
              projectName, is, cfg.getUserAppConfig().getUser(), null, projectDescription);

      Optional<DMPUser> dmpUser =
          dmpManager.findByDmpId(planUuid, cfg.getUserAppConfig().getUser());
      if (dmpUser.isEmpty()) {
        dmpUser =
            Optional.of(
                new DMPUser(
                    cfg.getUserAppConfig().getUser(),
                    new DmpDto(
                        planUuid,
                        projectName,
                        DMPSource.DSW,
                        null,
                        UriComponentsBuilder.fromUriString(
                                connCfg.getRepositoryURL().get() + DSW_PATH_PROJECTS + planUuid)
                            .build()
                            .toUri()
                            .toString())));
      }
      if (file != null) {
        dmpUser.get().setDmpDownloadFile(file);
      } else {
        log.warn("Unexpected null DSW project");
        throw new DSWProjectRetrievalException("DSW project " + planUuid + " was empty");
      }
      dmpManager.save(dmpUser.get());
    } catch (Exception e) {
      log.warn("Error attempting to save project with UUID " + planUuid, e);
      throw new DSWProjectRetrievalException(
          "Error attempting to save project with UUID " + planUuid, e);
    }
    return plan;
  }

  private JsonNode getJson(String url, HttpHeaders headers) throws URISyntaxException, IOException {
    User user = userManager.getAuthenticatedUserInSession();
    IntegrationInfo integration = integrationsHandler.getIntegration(user, DSW_APP_NAME);
    if (integration == null || !integration.isAvailable() || !integration.isEnabled()) {
      throw new IllegalStateException("DSW integration is not available or enabled");
    }
    URI uri = UriComponentsBuilder.fromUriString(url).build().toUri();
    byte[] body = destinationPolicy.get(uri, headers).getBody();
    return body == null || body.length == 0 ? null : mapper.readTree(body);
  }

  // Truncates a string that is past a maximum length and adds a suffix
  // denoting that truncation has occurred to the end.
  private String truncateDswString(String toTruncate, int maxLength) {
    if (null == toTruncate || toTruncate.length() <= maxLength) {
      return toTruncate;
    } else {
      String truncatedString =
          toTruncate.substring(0, maxLength - TRUNCATION_SUFFIX.length()) + TRUNCATION_SUFFIX;
      return truncatedString;
    }
  }
}
