# AD Replay — prototipo Android 0.1
Aplicación independiente de Rutas AD y Basurto. Cámara trasera, captura H.264 circular, eventos retrospectivos, biblioteca local. Solo para pruebas estacionarias. No subir vídeos a GitHub.
Estado: código inicial sin pruebas físicas ni compilación verificada. La duración puede variar hasta un GOP (1 s); antes de llenar el búfer se guardan menos de 50 s. GPS RaceBox por BLE con tiempo de recepción monotónico (latencia por validar). Cartografía base offline, Flic, euskera y pruebas de estabilidad pendientes.
Compilación: Gradle 8.7, JDK 17, Android SDK 35: gradle assembleDebug. GitHub Actions publica el APK de pruebas como artefacto si compila.
