plugins { kotlin("jvm") version "2.4.10" }
repositories { mavenCentral() }
dependencies {
    implementation("com.google.android:android:4.1.1.4") { isTransitive = false }
    implementation("org.jsoup:jsoup:1.22.2")
    implementation("org.jspecify:jspecify:1.0.1")
    implementation("com.squareup.okhttp3:okhttp:5.4.0")
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-core:1.11.0")
    implementation("org.jetbrains.kotlinx:kotlinx-serialization-json:1.11.0")
}
kotlin { jvmToolchain(21) }
tasks.register("hostClasspath") {
    dependsOn(tasks.classes)
    doLast {
        val output = layout.buildDirectory.file("host.path").get().asFile
        output.writeText(sourceSets.main.get().runtimeClasspath.asPath)
    }
}
