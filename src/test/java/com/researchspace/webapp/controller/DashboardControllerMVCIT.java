package com.researchspace.webapp.controller;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.model;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.researchspace.model.User;
import com.researchspace.model.comms.Communication;
import com.researchspace.model.comms.MessageOrRequest;
import com.researchspace.model.comms.MessageType;
import com.researchspace.model.comms.MsgOrReqstCreationCfg;
import com.researchspace.model.record.Folder;
import com.researchspace.model.record.RSForm;
import com.researchspace.model.record.StructuredDocument;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.test.web.servlet.MvcResult;

public class DashboardControllerMVCIT extends MVCTestBase {

  @BeforeEach
  public void setUp() throws Exception {
    super.setUp();
  }

  @Test
  public void loginAndListDashboard() throws Exception {
    setUpLoginAsPIUserAndCreateADocument();

    // now lists dashboard
    this.mockMvc
        .perform(get("/dashboard").principal(mockPrincipal))
        .andExpect(status().isOk())
        .andExpect(model().attributeExists("paginationList", "notificationList", "timeOfListing"));
  }

  /**
   * Reference: RSPAC-438
   *
   * @throws Exception
   */
  @Test
  public void listNotifications() throws Exception {

    User sender = createInitAndLoginAnyUser();
    logoutAndLoginAs(sender);

    // now lists notifications
    this.mockMvc
        .perform(get("/dashboard/ajax/listNotifications").principal(sender::getUsername))
        .andExpect(status().isOk())
        .andExpect(model().attributeExists("paginationList", "notificationList", "timeOfListing"));
  }

  /**
   * Reference: RSPAC-438
   *
   * @throws Exception
   */
  @Test
  public void listMessagesTest() throws Exception {

    User sender = createInitAndLoginAnyUser();
    User target = createInitAndLoginAnyUser();

    logoutAndLoginAs(sender);
    sendSimpleMessage(sender, "Hi there !", target);
    logoutAndLoginAs(target);
    MvcResult result =
        this.mockMvc
            .perform(get("/dashboard/ajax/allMessages").principal(target::getUsername))
            .andExpect(status().is2xxSuccessful())
            .andExpect(
                model().attributeExists("paginationList", "messages", "timeOfListing", "user"))
            .andReturn();
    assertNResults(result, 1);
  }

  @Test
  public void messageContentIsRenderedAsEscapedText() throws Exception {
    User sender = createInitAndLoginAnyUser();
    User target = createInitAndLoginAnyUser();
    String untrustedMessage = "<strong>untrusted message</strong>";
    sendSimpleMessage(sender, untrustedMessage, target);

    logoutAndLoginAs(target);
    MvcResult result =
        mockMvc
            .perform(get("/dashboard/ajax/allMessages").principal(target::getUsername))
            .andExpect(status().isOk())
            .andExpect(model().attributeExists("messages"))
            .andReturn();

    @SuppressWarnings("unchecked")
    List<MessageOrRequest> messages =
        (List<MessageOrRequest>) result.getModelAndView().getModelMap().get("messages");
    assertThat(messages).extracting(MessageOrRequest::getMessage).contains(untrustedMessage);

    String messagesJsp =
        Files.readString(
            Path.of("src/main/webapp/WEB-INF/pages/dashboard/messages_ajax.jsp"),
            StandardCharsets.UTF_8);
    assertThat(messagesJsp).containsOnlyOnce("<c:out value=\"${message.message}\" />");
  }

  @Test
  public void replyEndpointAccepts2000CharactersAndRejects2001() throws Exception {
    User sender = createInitAndLoginAnyUser();
    User target = createInitAndLoginAnyUser();
    Communication message = sendSimpleMessage(sender, "original", target);
    logoutAndLoginAs(target);

    mockMvc
        .perform(
            post("/dashboard/ajax/messageReply")
                .principal(target::getUsername)
                .param("messageOrRequestId", message.getId().toString())
                .param("message", "a".repeat(2000)))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.data").value("Success"));

    mockMvc
        .perform(
            post("/dashboard/ajax/messageReply")
                .principal(target::getUsername)
                .param("messageOrRequestId", message.getId().toString())
                .param("message", "a".repeat(2001)))
        .andExpect(status().isBadRequest());
  }

  @Test
  public void messageStatusEndpointAccepts2000CharactersAndRejects2001() throws Exception {
    User sender = createInitAndLoginAnyUser();
    User target = createInitAndLoginAnyUser();
    Folder root = folderMgr.getRootRecordForUser(sender, sender);
    RSForm form = createAnyForm(sender);
    StructuredDocument document = createDocumentInFolder(root, form, sender);
    MessageOrRequest request =
        doInTransaction(
            () -> {
              MsgOrReqstCreationCfg config = new MsgOrReqstCreationCfg();
              config.setMessageType(MessageType.REQUEST_RECORD_REVIEW);
              config.setRecordId(document.getId());
              return reqCreateMgr.createRequest(
                  config, sender.getUsername(), createUserSet(target), null, null);
            });
    logoutAndLoginAs(target);

    mockMvc
        .perform(
            post("/dashboard/ajax/messageStatus")
                .principal(target::getUsername)
                .param("messageOrRequestId", request.getId().toString())
                .param("status", "COMPLETED")
                .param("optionalMessage", "a".repeat(2000)))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.data").value("Success"));

    mockMvc
        .perform(
            post("/dashboard/ajax/messageStatus")
                .principal(target::getUsername)
                .param("messageOrRequestId", request.getId().toString())
                .param("status", "COMPLETED")
                .param("optionalMessage", "a".repeat(2001)))
        .andExpect(status().isBadRequest());
  }

  /**
   * Reference: RSPAC-438
   *
   * @throws Exception
   */
  @Test
  public void listMessagesTest2() throws Exception {

    User sender = createInitAndLoginAnyUser();
    User target = createInitAndLoginAnyUser();

    for (int i = 0; i < 10; i++) {
      logoutAndLoginAs(sender);
      sendSimpleMessage(sender, "Hi there ! Message (" + i + ")", target);
      logoutAndLoginAs(target);
      MvcResult result =
          this.mockMvc
              .perform(get("/dashboard/ajax/allMessages").principal(target::getUsername))
              .andExpect(status().is2xxSuccessful())
              .andExpect(
                  model().attributeExists("paginationList", "messages", "timeOfListing", "user"))
              .andReturn();
      assertNResults(result, i + 1);
    }
  }

  /**
   * Reference: RSPAC-438
   *
   * @throws Exception
   */
  @Test
  public void listMessagesTest3() throws Exception {

    User sender = createInitAndLoginAnyUser();
    User target = createInitAndLoginAnyUser();
    logoutAndLoginAs(sender);

    for (int i = 0; i <= 10; i++) {
      sendSimpleMessage(sender, "Hi there ! Message (" + i + ")", target);
    }

    logoutAndLoginAs(target);
    MvcResult result =
        this.mockMvc
            .perform(get("/dashboard/ajax/allMessages").principal(target::getUsername))
            .andExpect(status().is2xxSuccessful())
            .andExpect(
                model().attributeExists("paginationList", "messages", "timeOfListing", "user"))
            .andReturn();
    assertNResults(result, 10);
  }

  @Test
  public void listSentRequestTest1() throws Exception {
    User sender = createInitAndLoginAnyUser();
    User target = createInitAndLoginAnyUser();
    logoutAndLoginAs(sender);

    Folder rootFolder = folderMgr.getRootRecordForUser(sender, sender);
    RSForm form = createAnyForm(sender);
    StructuredDocument doc = createDocumentInFolder(rootFolder, form, sender);
    sendSharedRecordRequest(sender, doc, "read", target);

    MvcResult result =
        this.mockMvc
            .perform(get("/dashboard/ajax/listMyRequests").principal(sender::getUsername))
            .andExpect(status().is2xxSuccessful())
            .andExpect(
                model().attributeExists("paginationList", "messages", "timeOfListing", "user"))
            .andReturn();
    assertNResults(result, 1);
  }

  @Test
  public void listSentRequestTest2() throws Exception {
    User sender = createInitAndLoginAnyUser();
    User target = createInitAndLoginAnyUser();
    logoutAndLoginAs(sender);

    Folder rootFolder = folderMgr.getRootRecordForUser(sender, sender);

    for (int i = 0; i <= 10; i++) {
      RSForm form = createAnyForm(sender);
      StructuredDocument doc = createDocumentInFolder(rootFolder, form, sender);
      sendSharedRecordRequest(sender, doc, "read", target);
    }

    MvcResult result =
        this.mockMvc
            .perform(get("/dashboard/ajax/listMyRequests").principal(sender::getUsername))
            .andExpect(status().is2xxSuccessful())
            .andExpect(
                model().attributeExists("paginationList", "messages", "timeOfListing", "user"))
            .andReturn();
    assertNResults(result, 10);
  }

  @Test
  public void listMessagesByType() throws Exception {
    User sender = createInitAndLoginAnyUser();
    User target = createInitAndLoginAnyUser();
    logoutAndLoginAs(sender);
    sendSimpleMessage(sender, "hello", target);

    // now login as target and get ALL message listing:
    logoutAndLoginAs(target);
    MvcResult result =
        this.mockMvc
            .perform(get("/dashboard/ajax/allMessages").principal(target::getUsername))
            .andExpect(status().is2xxSuccessful())
            .andReturn();
    assertNResults(result, 1);

    // now we'll use an optional filter to include msg:
    result =
        this.mockMvc
            .perform(get("/dashboard/ajax/specialMessages").principal(target::getUsername))
            .andExpect(status().is2xxSuccessful())
            .andExpect(jsonPath("$.data.length()").value(0))
            .andReturn();
  }

  private void assertNResults(MvcResult result, int expectedResults) {
    List<MessageOrRequest> messagesList =
        (List<MessageOrRequest>) result.getModelAndView().getModelMap().get("messages");
    assertThat(messagesList).hasSize(expectedResults);
  }
}
