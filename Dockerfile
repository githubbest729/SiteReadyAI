# syntax=docker/dockerfile:1
FROM node:22.18.0-alpine

WORKDIR /app

COPY package.json ./
COPY . .

EXPOSE 3000

CMD ["node", "gate_test.js"]