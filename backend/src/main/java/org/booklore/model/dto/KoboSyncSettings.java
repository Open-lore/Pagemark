package org.booklore.model.dto;


import lombok.Data;

@Data
public class KoboSyncSettings {
    private Long id;
    private String userId;
    private String token;
    private boolean syncEnabled;
    private Float progressMarkAsReadingThreshold;
    private Float progressMarkAsFinishedThreshold;
    private boolean autoAddToShelf;
    private boolean readingTrackingEnabled;
    private String hardcoverApiKey;
    private boolean hardcoverSyncEnabled;
}
