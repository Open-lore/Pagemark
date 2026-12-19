INSERT INTO user_settings (user_id, setting_key, setting_value)
SELECT user_id,
       'sidebarLayout',
       JSON_OBJECTAGG(
               CASE setting_key
                   WHEN 'sidebarLibrarySorting' THEN 'library'
                   WHEN 'sidebarShelfSorting' THEN 'shelf'
                   ELSE 'magicShelf'
                   END,
               JSON_OBJECT(
                       'sort',
                       CASE
                           WHEN LOWER(JSON_VALUE(setting_value, '$.field')) = 'id'
                               THEN CASE
                                        WHEN LOWER(JSON_VALUE(setting_value, '$.order')) = 'desc' THEN 'creationDesc'
                                        ELSE 'creationAsc'
                                    END
                           WHEN LOWER(JSON_VALUE(setting_value, '$.order')) = 'desc' THEN 'nameDesc'
                           ELSE 'nameAsc'
                           END,
                       'order', JSON_ARRAY(),
                       'hidden', JSON_ARRAY()
               )
       )
FROM user_settings
WHERE setting_key IN ('sidebarLibrarySorting', 'sidebarShelfSorting', 'sidebarMagicShelfSorting')
  AND JSON_VALID(setting_value)
  AND JSON_TYPE(setting_value) = 'OBJECT'
  AND NOT (COALESCE(LOWER(JSON_VALUE(setting_value, '$.field')), '') = 'id'
    AND COALESCE(LOWER(JSON_VALUE(setting_value, '$.order')), '') <> 'desc')
GROUP BY user_id
ON DUPLICATE KEY UPDATE setting_value = JSON_MERGE_PATCH(VALUES(setting_value), setting_value);

DELETE
FROM user_settings
WHERE setting_key IN ('sidebarLibrarySorting', 'sidebarShelfSorting', 'sidebarMagicShelfSorting');

DELETE
FROM app_settings
WHERE name IN ('sidebar_library_sorting', 'sidebar_shelf_sorting');
