-- Notes become HTML with paragraphs, bold, italic and underline. The plain notes so far are escaped and
-- each of their lines becomes a paragraph, so they read the same.
UPDATE "webs" SET "notes" = '<p>' || replace(
  replace(replace(replace(replace("notes", E'\r', ''), '&', '&amp;'), '<', '&lt;'), '>', '&gt;'),
  E'\n', '</p><p>'
) || '</p>'
WHERE "notes" <> '';
