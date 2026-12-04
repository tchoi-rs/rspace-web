package com.researchspace.webapp.integrations.dsw;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.researchspace.model.User;
import com.researchspace.model.dto.IntegrationInfo;
import com.researchspace.service.IntegrationsHandler;
import com.researchspace.service.JsonMessageSource;
import com.researchspace.service.MessageSourceUtils;
import com.researchspace.service.UserAppConfigManager;
import com.researchspace.service.UserManager;
import com.researchspace.testutils.TestFactory;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.http.HttpStatus;
import org.springframework.test.util.ReflectionTestUtils;

@ExtendWith(MockitoExtension.class)
class DSWControllerAvailabilityTest {

  @Mock private DSWClient dswClient;
  @Mock private UserManager userManager;
  @Mock private UserAppConfigManager userAppConfigManager;
  @Mock private IntegrationsHandler integrationsHandler;

  private User user;
  private DSWController controller;

  @BeforeEach
  void setUp() {
    user = TestFactory.createAnyUser("dsw-user");
    controller =
        new DSWController(dswClient, userManager, userAppConfigManager, integrationsHandler);
    ReflectionTestUtils.setField(
        controller, "messages", new MessageSourceUtils(new JsonMessageSource()));
    when(userManager.getAuthenticatedUserInSession()).thenReturn(user);
  }

  @Test
  void doesNotCallDswWhenIntegrationIsUnavailable() throws Exception {
    IntegrationInfo integration = new IntegrationInfo();
    integration.setAvailable(false);
    integration.setEnabled(true);
    when(integrationsHandler.getIntegration(user, "DSW")).thenReturn(integration);

    assertEquals(HttpStatus.FORBIDDEN, controller.currentUsers("server").getStatusCode());
    assertNotNull(controller.listDSWPlans("server").getErrorMsg());
    assertNotNull(controller.importPlan("server", "plan").getErrorMsg());

    verifyNoDswRequests();
    verify(userAppConfigManager, never()).getByAppName("app.dsw", user);
  }

  @Test
  void doesNotCallDswWhenUserHasNotEnabledIntegration() throws Exception {
    IntegrationInfo integration = new IntegrationInfo();
    integration.setAvailable(true);
    integration.setEnabled(false);
    when(integrationsHandler.getIntegration(user, "DSW")).thenReturn(integration);

    assertEquals(HttpStatus.FORBIDDEN, controller.currentUsers("server").getStatusCode());
    assertNotNull(controller.listDSWPlans("server").getErrorMsg());
    assertNotNull(controller.importPlan("server", "plan").getErrorMsg());

    verifyNoDswRequests();
  }

  private void verifyNoDswRequests() throws Exception {
    verify(dswClient, never())
        .currentUser(org.mockito.ArgumentMatchers.anyString(), org.mockito.ArgumentMatchers.any());
    verify(dswClient, never())
        .getProjectsForCurrentUserJson(
            org.mockito.ArgumentMatchers.anyString(), org.mockito.ArgumentMatchers.any());
    verify(dswClient, never())
        .importPlan(
            org.mockito.ArgumentMatchers.anyString(),
            org.mockito.ArgumentMatchers.any(),
            org.mockito.ArgumentMatchers.anyString());
  }
}
