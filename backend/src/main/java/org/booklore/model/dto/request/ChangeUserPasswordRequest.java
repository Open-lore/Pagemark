package org.booklore.model.dto.request;

import lombok.Data;
import tools.jackson.databind.annotation.JsonDeserialize;
import tools.jackson.databind.deser.jdk.StringDeserializer;

@Data
public class ChangeUserPasswordRequest {
    private Long userId;
    @JsonDeserialize(using = StringDeserializer.class)
    private String newPassword;
}
