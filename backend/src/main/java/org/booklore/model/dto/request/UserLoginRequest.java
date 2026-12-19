package org.booklore.model.dto.request;

import jakarta.validation.constraints.NotBlank;
import lombok.Data;
import tools.jackson.databind.annotation.JsonDeserialize;
import tools.jackson.databind.deser.jdk.StringDeserializer;

@Data
public class UserLoginRequest {
    @NotBlank(message = "Username must not be blank")
    private String username;

    @NotBlank(message = "Password must not be blank")
    @JsonDeserialize(using = StringDeserializer.class)
    private String password;
}
