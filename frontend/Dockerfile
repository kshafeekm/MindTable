FROM node:20-alpine

WORKDIR /app

ARG API_INTERNAL_URL=http://127.0.0.1:5001
ENV API_INTERNAL_URL=$API_INTERNAL_URL

COPY package.json package-lock.json ./
RUN npm ci

COPY . .
RUN npm run build

EXPOSE 3000

CMD ["npm", "start"]
