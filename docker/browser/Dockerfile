# Headless Chromium for Chatty's browser tools (see server.mjs). The Playwright
# version must match the `playwright-core` dependency in package.json exactly;
# bump both together (and the Playwright image tag here).
FROM mcr.microsoft.com/playwright:v1.65.0-noble
WORKDIR /srv
# Installed at build time: at runtime the container has no internet access of its own.
RUN npm install --no-save playwright-core@1.65.0 && npm cache clean --force
COPY server.mjs ./
USER pwuser
EXPOSE 3000
CMD ["node", "server.mjs"]
