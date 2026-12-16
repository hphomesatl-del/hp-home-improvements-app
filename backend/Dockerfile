FROM node:20-alpine

# Cache-bust knob: Railway passes --build-arg APP_BUILD_ID=<epoch> to force a fresh build
ARG APP_BUILD_ID=dev
ENV APP_BUILD_ID=${APP_BUILD_ID}

WORKDIR /app

# Copy package files
COPY package*.json ./

# Install dependencies
RUN npm ci --only=production

# Copy backend code
COPY . .

# Expose port
EXPOSE 5001

# Start server
CMD ["npm", "start"]
