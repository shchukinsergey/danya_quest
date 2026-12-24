FROM node:24-alpine
WORKDIR /app
COPY index.html monitor.html server.cjs ./
EXPOSE 80
CMD ["node","server.cjs"]
