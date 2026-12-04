# Estágio 1: Build com Maven
FROM maven:3.9.9-eclipse-temurin-21 AS build
WORKDIR /workspace
COPY pom.xml .
COPY vault-api/pom.xml vault-api/
COPY vault-dados/pom.xml vault-dados/
COPY vault-simulador/pom.xml vault-simulador/
COPY vault-api/src vault-api/src
RUN mvn -pl vault-api clean package -DskipTests

# Estágio 2: Runtime leve
FROM eclipse-temurin:21-jre
RUN apt-get update && apt-get install -y --no-install-recommends curl && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY --from=build /workspace/vault-api/target/*.jar app.jar
EXPOSE 8080
ENTRYPOINT ["java", "-jar", "app.jar"]