# syntax=docker/dockerfile:1

FROM node:20-alpine AS builder
RUN apk add --no-cache curl
WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

COPY . .
RUN npm run build

FROM node:20-alpine AS runner
RUN apk add --no-cache tzdata
WORKDIR /app

ENV NODE_ENV=production
ENV TZ=Asia/Ho_Chi_Minh
ENV PORT=4000

COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

COPY --from=builder /app/dist ./dist
COPY --from=builder /app/*.traineddata ./

RUN chown -R node:node /app
USER node

EXPOSE 4000

CMD ["npm", "run", "start:migrate"]
