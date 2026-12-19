package org.booklore.model.dto.request;

import org.booklore.model.enums.OpdsSortOrder;
import lombok.Data;
import tools.jackson.databind.annotation.JsonDeserialize;
import tools.jackson.databind.deser.jdk.StringDeserializer;

@Data
public class OpdsUserV2CreateRequest {
    private String username;
    @JsonDeserialize(using = StringDeserializer.class)
    private String password;
    private OpdsSortOrder sortOrder;
}
