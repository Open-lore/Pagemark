package org.booklore.model.dto.request;

import lombok.Data;
import tools.jackson.databind.annotation.JsonDeserialize;
import tools.jackson.databind.deser.jdk.StringDeserializer;

@Data
public class ChangePasswordRequest {
    @JsonDeserialize(using = StringDeserializer.class)
    private String currentPassword;
    @JsonDeserialize(using = StringDeserializer.class)
    private String newPassword;
}
