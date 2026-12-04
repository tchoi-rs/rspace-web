package com.researchspace.webapp.controller;

import static org.assertj.core.api.Assertions.assertThat;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.researchspace.core.testutil.JakartaValidatorTest;
import com.researchspace.documentconversion.spi.ConversionResult;
import com.researchspace.documentconversion.spi.DocumentConversionService;
import com.researchspace.files.service.FileStore;
import com.researchspace.model.EcatDocumentFile;
import com.researchspace.model.FileProperty;
import com.researchspace.model.User;
import com.researchspace.service.BaseRecordManager;
import com.researchspace.service.IMediaFactory;
import com.researchspace.service.JsonMessageSource;
import com.researchspace.service.MessageSourceUtils;
import com.researchspace.service.RecordManager;
import com.researchspace.service.UserManager;
import com.researchspace.testutils.TestFactory;
import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;
import java.nio.file.Files;
import java.util.Optional;
import java.util.concurrent.atomic.AtomicReference;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.Mockito;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.http.ResponseEntity;

@ExtendWith(MockitoExtension.class)
public class ImageControllerTest extends JakartaValidatorTest {

  @Mock UserManager usrMgr;
  @Mock RecordManager recordMgr;
  @Mock BaseRecordManager baseRecordManager;
  @Mock FileStore fStore;
  @Mock IMediaFactory mediaFactory;
  @Mock DocumentConversionService docConverter;
  @InjectMocks private ImageController imgController;
  User anyUser;

  @BeforeEach
  public void setUp() throws Exception {
    anyUser = TestFactory.createAnyUser("any");
    imgController.setMessageSource(new MessageSourceUtils(new JsonMessageSource()));
  }

  @AfterEach
  public void tearDown() throws Exception {}

  @Test
  public void generateThumbnailNotCalledAfterMaxRetriesExceeeded() throws IOException {
    EcatDocumentFile doc = setUpThumbnailMocks();
    doc.setNumThumbnailConversionAttemptsMade((byte) 3);
    byte[] fallback = new byte[] {1, 2, 3, 4};
    when(mediaFactory.getFileSuffixIcon(doc.getFileName())).thenReturn(fallback);
    ResponseEntity<byte[]> resp = imgController.getDocThumbnail(doc.getId(), null);
    assertThat(resp.getBody()).hasSameSizeAs(fallback);
    verify(recordMgr, never()).save(doc, anyUser);
  }

  private EcatDocumentFile setUpThumbnailMocks() {
    EcatDocumentFile doc = TestFactory.createEcatDocument(123, anyUser);
    when(usrMgr.getAuthenticatedUserInSession()).thenReturn(anyUser);
    when(baseRecordManager.retrieveMediaFile(
            Mockito.eq(anyUser),
            Mockito.eq(doc.getId()),
            Mockito.any(),
            Mockito.any(),
            Mockito.any()))
        .thenReturn(doc);
    return doc;
  }

  @Test
  public void generateThumbnailCalledIfNotExists() throws IOException {
    EcatDocumentFile doc = setUpThumbnailMocks();
    when(docConverter.supportsConversion(doc, "png")).thenReturn(true);
    doc.setNumThumbnailConversionAttemptsMade((byte) 1);
    AtomicReference<File> convertedFile = new AtomicReference<>();
    when(docConverter.convert(Mockito.eq(doc), Mockito.eq("png"), Mockito.any(File.class)))
        .thenAnswer(
            invocation -> {
              File output = invocation.getArgument(2);
              Files.write(output.toPath(), new byte[] {1, 2, 3});
              convertedFile.set(output);
              return new ConversionResult(output, "png");
            });

    ResponseEntity<byte[]> resp = imgController.getDocThumbnail(doc.getId(), null);
    assertThat(resp.getBody()).containsExactly(1, 2, 3);
    assertThat(convertedFile.get()).doesNotExist();
    verify(recordMgr).save(doc, anyUser);
  }

  @Test
  public void storedThumbnailInputStreamIsClosed() throws IOException {
    EcatDocumentFile doc = setUpThumbnailMocks();
    FileProperty thumbnail = new FileProperty();
    doc.setDocThumbnailFP(thumbnail);
    File storedThumbnail = File.createTempFile("stored-thumbnail", ".png");
    try {
      Files.write(storedThumbnail.toPath(), new byte[] {1, 2, 3});
      TrackingFileInputStream input = new TrackingFileInputStream(storedThumbnail);
      when(fStore.retrieve(thumbnail)).thenReturn(Optional.of(input));

      ResponseEntity<byte[]> response = imgController.getDocThumbnail(doc.getId(), null);

      assertThat(response.getBody()).containsExactly(1, 2, 3);
      assertTrue(input.closed);
    } finally {
      Files.deleteIfExists(storedThumbnail.toPath());
    }
  }

  private static class TrackingFileInputStream extends FileInputStream {
    private boolean closed;

    TrackingFileInputStream(File file) throws IOException {
      super(file);
    }

    @Override
    public void close() throws IOException {
      closed = true;
      super.close();
    }
  }
}
