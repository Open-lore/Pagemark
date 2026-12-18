import org.gradle.api.tasks.Copy
import org.gradle.api.tasks.SourceSetContainer
import org.gradle.api.tasks.testing.Test
import org.gradle.testing.jacoco.tasks.JacocoReport
import org.springframework.boot.gradle.tasks.bundling.BootJar
import org.springframework.boot.gradle.tasks.run.BootRun

plugins {
    java
    id("org.springframework.boot") version "4.2.0"
    id("io.spring.dependency-management") version "1.1.7"
    id("org.hibernate.orm") version "7.4.18.Final"
    id("com.github.ben-manes.versions") version "0.67.0"
    jacoco
}

group = "org.booklore"
version = (System.getenv("APP_VERSION") ?: "0.0.1-SNAPSHOT").replace(Regex("^v"), "")

val defaultFrontendDistDir = file("${rootDir}/../frontend/dist/grimmory/browser")
val configuredFrontendDistDir = providers.gradleProperty("frontendDistDir")
    .map { file(it) }

java {
    toolchain {
        languageVersion = JavaLanguageVersion.of(25)
    }
}

tasks.withType<JavaCompile>().configureEach {
    options.compilerArgs.add("--enable-preview")
}

val useLocalLibs = providers.gradleProperty("useLocalLibs").isPresent
val mainSourceSet = the<SourceSetContainer>()["main"]
val openApiOutputDir = layout.buildDirectory.dir("openapi")
val openApiOutputFile = openApiOutputDir.map { it.file("grimmory-openapi.json") }
val openApiLogFile = openApiOutputDir.map { it.file("export-openapi.log") }
val openApiExportScript = layout.projectDirectory.file("scripts/export-openapi.sh")

repositories {
    if (useLocalLibs) mavenLocal()
    mavenCentral()
    maven(url = "https://jitpack.io")
}

fun pdfiumNativesClassifier(): String {
    // Support cross-compilation: check for explicit target overrides first
    val targetPlatform = System.getenv("TARGETPLATFORM")
        ?: project.findProperty("targetPlatform")?.toString()
    val targetArch = System.getenv("TARGETARCH")
        ?: project.findProperty("targetArch")?.toString()

    val osName: String
    val arch: String

    if (targetPlatform != null) {
        // Docker TARGETPLATFORM format: linux/amd64, linux/arm64
        val parts = targetPlatform.split("/")
        osName = parts.getOrElse(0) { "linux" }
        arch = parts.getOrElse(1) { "amd64" }
    } else {
        osName = System.getProperty("os.name").lowercase()
        arch = targetArch ?: System.getProperty("os.arch").lowercase()
    }

    val osKey = when {
        "win" in osName -> "windows"
        "mac" in osName || "darwin" in osName -> "darwin"
        "nux" in osName || "linux" in osName -> {
            val libcOverride = (System.getenv("TARGETLIBC")
                ?: project.findProperty("targetLibc")?.toString())?.lowercase()
            val isMusl = when (libcOverride) {
                "musl" -> true
                "gnu", "glibc" -> false
                else -> if (targetPlatform != null) false else runCatching {
                    val libDir = File("/lib")
                    libDir.exists() && (libDir.listFiles()?.any { f -> f.name.startsWith("ld-musl-") } == true)
                }.getOrElse {
                    runCatching { File("/proc/self/maps").readText().contains("musl") }.getOrDefault(false)
                }
            }
            if (isMusl) "linux-musl" else "linux"
        }
        else -> error("Unsupported OS: $osName")
    }

    val archKey = when (arch) {
        "x86_64", "amd64" -> "x64"
        "aarch64", "arm64" -> "arm64"
        else -> error("Unsupported architecture: $arch")
    }

    return "natives-$osKey-$archKey"
}

configurations {
    compileOnly {
        extendsFrom(configurations.annotationProcessor.get())
    }
}

val openApiExportRuntimeOnly by configurations.creating

dependencies {
    // --- Spring Boot ---
    implementation("org.springframework.boot:spring-boot-starter-data-jpa")
    implementation("org.springframework.boot:spring-boot-starter-web")
    implementation("org.springframework.boot:spring-boot-starter-validation")
    implementation("org.springframework.boot:spring-boot-starter-websocket")
    implementation("org.springframework.boot:spring-boot-starter-actuator")
    implementation("org.springframework.boot:spring-boot-starter-security")
    implementation("org.springframework.boot:spring-boot-starter-mail")
    implementation("org.springframework.boot:spring-boot-http-client")
    implementation("com.nimbusds:nimbus-jose-jwt:10.11")

    // --- Reactive Streams ---
    implementation("io.projectreactor:reactor-core")

    // --- Database & Migration ---
    implementation("org.mariadb.jdbc:mariadb-java-client:3.5.11")
    implementation("org.springframework.boot:spring-boot-starter-flyway")
    implementation("org.flywaydb:flyway-mysql")

    // --- Lombok (For Clean Code) ---
    compileOnly("org.projectlombok:lombok:1.18.48")
    annotationProcessor("org.projectlombok:lombok:1.18.48")

    // --- Book & Image Processing ---
    val pdfium4jVersion = if (useLocalLibs) "+" else "1.3.0"
    implementation("org.grimmory:pdfium4j:$pdfium4jVersion")
    runtimeOnly("org.grimmory:pdfium4j:$pdfium4jVersion:${pdfiumNativesClassifier()}")

    // --- TwelveMonkeys ImageIO ---
    implementation("com.twelvemonkeys.imageio:imageio-jpeg:3.15.3")
    implementation("com.twelvemonkeys.imageio:imageio-tiff:3.15.3")
    implementation("com.twelvemonkeys.imageio:imageio-webp:3.15.3")
    implementation("com.twelvemonkeys.imageio:imageio-bmp:3.15.3")

    // epub4j-grimmory fork publishes as org.grimmory:epub4j-core
    implementation("org.grimmory:epub4j-core:2.1.0")

    // --- Audio Metadata (Audiobook Support) ---
    implementation("com.github.RouHim:jaudiotagger:2.0.40")

    // --- Archive Support ---
    implementation("com.github.junrar:junrar:8.1.2")

    // --- JSON & Web Scraping ---
    implementation("org.jsoup:jsoup:1.24.1")

    // --- i18n / Language Normalization ---
    implementation("com.neovisionaries:nv-i18n:1.29")

    // --- Mapping (DTOs & Entities) ---
    implementation("org.mapstruct:mapstruct:1.6.3")
    annotationProcessor("org.mapstruct:mapstruct-processor:1.6.3")

    // --- API Documentation ---
    implementation("org.springdoc:springdoc-openapi-starter-webmvc-api:3.2.1")
    implementation("org.apache.commons:commons-compress:1.28.0")
    implementation("org.tukaani:xz:1.12") // Required by commons-compress for 7z support
    implementation("org.apache.commons:commons-text:1.15.0")

    // --- MIME Detection ---
    implementation("org.apache.tika:tika-core:4.2.0")

    // --- XML Support (JAXB) ---
    implementation("jakarta.xml.bind:jakarta.xml.bind-api:4.0.6")
    runtimeOnly("org.glassfish.jaxb:jaxb-runtime:4.0.9")

    // --- Template Engine ---
    implementation("org.freemarker:freemarker:2.3.35")

    // --- Jackson 3 ---
    implementation("tools.jackson.core:jackson-core")
    implementation("tools.jackson.core:jackson-databind")

    // --- Jackson 2 (Compatibility) ---
    // jackson-annotations version is managed by Jackson 3 BOM (requires 2.20+)
    implementation("com.fasterxml.jackson.core:jackson-annotations")

    // --- Caching ---
    implementation("org.springframework.boot:spring-boot-starter-cache")
    implementation("com.github.ben-manes.caffeine:caffeine:3.3.1")

    // --- Test Dependencies ---
    testImplementation("org.springframework.boot:spring-boot-starter-test")
    testImplementation("org.springframework.boot:spring-boot-test-autoconfigure")
    testImplementation("org.assertj:assertj-core:3.27.7")
    testImplementation("org.testcontainers:testcontainers-mariadb")
    add(openApiExportRuntimeOnly.name, "com.h2database:h2")
}

dependencyLocking {
    lockAllConfigurations()
}

hibernate {
    enhancement {
        enableAssociationManagement = false
        enableLazyInitialization = true
    }
}

val testSourceSet = the<SourceSetContainer>()["test"]

tasks.withType<Test>().configureEach {
    maxHeapSize = "2560m"
    jvmArgs("-XX:+EnableDynamicAgentLoading", "--enable-native-access=ALL-UNNAMED", "--enable-preview")
}

tasks.named<Test>("test") {
    inputs.property("runProductionSpaTests", providers.environmentVariable("RUN_PRODUCTION_SPA_TESTS").orElse("false"))
    useJUnitPlatform {
        excludeTags("database")
    }
    finalizedBy(tasks.named("jacocoTestReport"))
}

val databaseTest = tasks.register<Test>("databaseTest") {
    group = "verification"
    description = "Run database tests via Testcontainers (configured by TEST_DATABASE and TEST_DATABASE_VERSION)."
    testClassesDirs = testSourceSet.output.classesDirs
    classpath = testSourceSet.runtimeClasspath
    useJUnitPlatform {
        includeTags("database")
    }
    inputs.property("testDatabase", providers.environmentVariable("TEST_DATABASE").orElse(""))
    inputs.property("testDatabaseVersion", providers.environmentVariable("TEST_DATABASE_VERSION").orElse(""))
    shouldRunAfter(tasks.named("test"))
}

tasks.named("check") {
    dependsOn(databaseTest)
}

tasks.named<JacocoReport>("jacocoTestReport") {
    dependsOn(tasks.named("test"))
    reports {
        xml.required.set(true)
        html.required.set(true)
    }
}

val jacocoFullReport = tasks.register<JacocoReport>("jacocoFullReport") {
    group = "verification"
    description = "Generate a combined JaCoCo coverage report from unit and database tests."
    dependsOn(tasks.named("test"), databaseTest)
    executionData(tasks.named("test").get(), databaseTest.get())
    sourceSets(mainSourceSet)
    reports {
        xml.required.set(true)
        html.required.set(true)
    }
}

tasks.named<Copy>("processResources") {
    val frontendResourcesDir = configuredFrontendDistDir
        .orElse(providers.provider { defaultFrontendDistDir })
        .get()

    inputs.property("frontendDistDir", frontendResourcesDir.absolutePath)
    inputs.property("hasFrontendResources", frontendResourcesDir.exists())

    if (frontendResourcesDir.exists()) {
        from(frontendResourcesDir) {
            into("static")
        }
    }
}

tasks.named<BootRun>("bootRun") {
    jvmArgs("--enable-native-access=ALL-UNNAMED", "--enable-preview")
    if (System.getenv("REMOTE_DEBUG_ENABLED") == "true") {
        jvmArgs("-agentlib:jdwp=transport=dt_socket,server=y,suspend=n,address=*:5005")
    }
}

tasks.named<BootJar>("bootJar") {
    mainClass.set("org.booklore.BookloreApplication")
    into("/META-INF") {
        from("../NOTICE", "../LICENSE")
    }
}

tasks.register("exportOpenApi") {
    group = "documentation"
    description = "Boot the backend with the openapi-export profile and write build/openapi/grimmory-openapi.json."
    dependsOn(tasks.named("classes"))
    inputs.files(mainSourceSet.runtimeClasspath, openApiExportRuntimeOnly, openApiExportScript)
    outputs.file(openApiOutputFile)

    doLast {
        val outputFile = openApiOutputFile.get().asFile
        val logFile = openApiLogFile.get().asFile
        val classpath = files(mainSourceSet.runtimeClasspath, openApiExportRuntimeOnly).asPath
        val javaExecutable = javaToolchains.launcherFor {
            languageVersion.set(JavaLanguageVersion.of(25))
        }.get().executablePath.asFile.absolutePath

        val result = ProcessBuilder(
            "bash",
            openApiExportScript.asFile.absolutePath,
            javaExecutable,
            classpath,
            outputFile.absolutePath
        )
            .directory(project.projectDir)
            .inheritIO()
            .apply {
                environment()["OPENAPI_EXPORT_LOG_FILE"] = logFile.absolutePath
            }
            .start()

        val exitCode = result.waitFor()
        check(exitCode == 0) { "OpenAPI export script failed with exit code $exitCode. See ${logFile.absolutePath}." }
    }
}

tasks.register("buildOpenApiArtifacts") {
    group = "build"
    description = "Build the backend jar and export build/openapi/grimmory-openapi.json from the openapi-export profile."
    dependsOn(tasks.named("bootJar"), tasks.named("exportOpenApi"))
}
