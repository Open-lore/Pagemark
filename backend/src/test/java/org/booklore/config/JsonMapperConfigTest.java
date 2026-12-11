package org.booklore.config;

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
}
