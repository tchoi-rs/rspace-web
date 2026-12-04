package com.researchspace.model.dtos;

import com.fasterxml.jackson.annotation.JsonSetter;
import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.NoArgsConstructor;

@Data
@AllArgsConstructor
@NoArgsConstructor
public class ShareConfigCommand {

  public enum PublicationMode {
    INTERNET,
    LINK
  }

  private Long[] idsToShare;
  private ShareConfigElement[] values;
  private boolean publish;
  private PublicationMode publicationMode;

  @JsonSetter("publicationMode")
  public void setPublicationModeFromJson(String value) {
    try {
      publicationMode = value == null ? null : PublicationMode.valueOf(value);
    } catch (IllegalArgumentException ex) {
      publicationMode = null;
    }
  }

  public ShareConfigCommand(Long[] idToShare, ShareConfigElement[] values) {
    this(idToShare, values, false, null);
  }

  public ShareConfigCommand(Long[] idToShare, ShareConfigElement[] values, boolean publish) {
    this(idToShare, values, publish, null);
  }
}
