package org.booklore.config;

import org.booklore.model.dto.UserCreateRequest;
import org.booklore.model.dto.request.ChangePasswordRequest;
import org.booklore.model.dto.request.ChangeUserPasswordRequest;
import org.booklore.model.dto.request.InitialUserRequest;
import org.booklore.model.dto.request.OpdsUserV2CreateRequest;
import org.booklore.model.dto.request.UserLoginRequest;
import org.junit.jupiter.api.Test;
import org.springframework.boot.autoconfigure.AutoConfigurations;
import org.springframework.boot.jackson.autoconfigure.JacksonAutoConfiguration;
import org.springframework.boot.test.context.runner.ApplicationContextRunner;
import tools.jackson.databind.json.JsonMapper;

import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;

class JsonMapperConfigTest {

    record Book(String title, List<String> authors) {
    }

    @Test
    void appJsonMapperStripsNullCharactersWhenDecoding() {
        String json = "{\"title\":\"Du\\u0000ne\",\"authors\":[\"Frank\\u0000 Herbert\"]}";

        new ApplicationContextRunner()
                .withConfiguration(AutoConfigurations.of(JacksonAutoConfiguration.class))
                .withUserConfiguration(JsonMapperConfig.class)
                .run(context -> {
                    JsonMapper mapper = context.getBean(JsonMapper.class);

                    assertThat(mapper.readValue(json, Book.class)).isEqualTo(new Book("Dune", List.of("Frank Herbert")));
                    assertThat(mapper.readTree(json).get("title").asString()).isEqualTo("Dune");
                });
    }

    @Test
    void passwordsReachTheHasherUnchanged() {
        String user = "\"username\":\"ad\\u0000min\",";
        String passwords = "\"password\":\"pa\\u0000ss\",\"currentPassword\":\"pa\\u0000ss\",\"newPassword\":\"pa\\u0000ss\"";
        String json = "{" + user + passwords + "}";

        new ApplicationContextRunner()
                .withConfiguration(AutoConfigurations.of(JacksonAutoConfiguration.class))
                .withUserConfiguration(JsonMapperConfig.class)
                .run(context -> {
                    JsonMapper mapper = context.getBean(JsonMapper.class);

                    UserLoginRequest login = mapper.readValue(json, UserLoginRequest.class);
                    assertThat(login.getUsername()).isEqualTo("admin");
                    assertThat(login.getPassword()).isEqualTo("pa\0ss");
                    assertThat(mapper.readValue(json, InitialUserRequest.class).getPassword()).isEqualTo("pa\0ss");
                    assertThat(mapper.readValue(json, UserCreateRequest.class).getPassword()).isEqualTo("pa\0ss");
                    assertThat(mapper.readValue(json, OpdsUserV2CreateRequest.class).getPassword()).isEqualTo("pa\0ss");
                    assertThat(mapper.readValue(json, ChangeUserPasswordRequest.class).getNewPassword()).isEqualTo("pa\0ss");
                    ChangePasswordRequest change = mapper.readValue(json, ChangePasswordRequest.class);
                    assertThat(change.getCurrentPassword()).isEqualTo("pa\0ss");
                    assertThat(change.getNewPassword()).isEqualTo("pa\0ss");
                });
    }
}
