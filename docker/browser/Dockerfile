# Chromium for Chatty's browser tools, on a virtual display (see server.mjs). The Playwright
# version must match the `playwright-core` dependency in package.json exactly;
# bump both together (and the Playwright image tag here).
FROM mcr.microsoft.com/playwright:v1.66.1-noble
WORKDIR /srv
# Installed at build time: at runtime the container has no internet access of its own.
RUN npm install --no-save playwright-core@1.66.1 && npm cache clean --force
COPY server.mjs ./
USER pwuser
EXPOSE 3000
CMD ["node", "server.mjs"]
