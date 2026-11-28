# Presidio analyzer for Chatty's private data check: English and German.
# The stock image only analyzes English; this one adds a German spaCy model
# and Presidio's German ID recognizers (Steuer-ID, Personalausweis, Pass,
# Sozialversicherungs- and Krankenversichertennummer, Führerschein).
FROM ghcr.io/data-privacy-stack/presidio-analyzer:latest

COPY nlp.yaml analyzer.yaml recognizers.yaml /app/chatty/
ENV NLP_CONF_FILE=chatty/nlp.yaml \
	ANALYZER_CONF_FILE=chatty/analyzer.yaml \
	RECOGNIZER_REGISTRY_CONF_FILE=chatty/recognizers.yaml

# The German spaCy model; en_core_web_lg is already in the base image.
RUN python -m spacy download de_core_news_md
