Self-hosted fonts (SIL Open Font License 1.1), taken from the npm packages
`@fontsource-variable/alexandria` (headings) and `@fontsource/ibm-plex-sans-arabic` (body text),
so builds never depend on fonts.googleapis.com.

Each family is split into a Latin and an Arabic file. Alexandria is a variable font; IBM Plex Sans Arabic
ships only weights 400, 500 and 600
(the Arabic 500 file is left out to save data; Arabic medium text is drawn with 400).
