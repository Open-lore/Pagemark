package org.booklore.config;

import org.apache.commons.lang3.StringUtils;
import org.springframework.boot.jackson.autoconfigure.JsonMapperBuilderCustomizer;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import tools.jackson.core.JsonParser;
import tools.jackson.databind.DeserializationContext;
import tools.jackson.databind.deser.jdk.StringDeserializer;
import tools.jackson.databind.module.SimpleModule;
import tools.jackson.databind.node.JsonNodeFactory;
import tools.jackson.databind.node.StringNode;

@Configuration
public class JsonMapperConfig {

    @Bean
    public JsonMapperBuilderCustomizer nullCharacterStrippingCustomizer() {
        return builder -> builder
                .addModule(new SimpleModule().addDeserializer(String.class, new StringDeserializer() {
                    @Override
                    public String deserialize(JsonParser p, DeserializationContext ctxt) {
                        return StringUtils.remove(super.deserialize(p, ctxt), '\0');
                    }
                }))
                .nodeFactory(new JsonNodeFactory() {
                    @Override
                    public StringNode stringNode(String text) {
                        return super.stringNode(StringUtils.remove(text, '\0'));
                    }
                });
    }
}
