FROM node:22-alpine
WORKDIR /app
COPY package.json package-lock.json* ./
RUN npm install
COPY . .
RUN npm run build
ENV API_URL=http://api:4481
EXPOSE 4480
CMD ["npm", "start"]
