import java.io.InputStream;
import java.io.OutputStream;
import java.security.MessageDigest;
import java.util.HashSet;
import java.util.HexFormat;
import java.util.Locale;
import java.util.jar.JarFile;

class VerifyJar {
    public static void main(String[] args) throws Exception {
        String expected = args[1];
        var seen = new HashSet<String>();
        int classes = 0;
        long uncompressed = 0;
        try (var jar = new JarFile(args[0], true)) {
            if (jar.getManifest() == null) throw new SecurityException("JAR has no manifest");
            var entries = jar.entries();
            while (entries.hasMoreElements()) {
                var entry = entries.nextElement();
                String name = entry.getName();
                if (!seen.add(name)) throw new SecurityException("Duplicate JAR entry");
                String upper = name.toUpperCase(Locale.ROOT);
                if (entry.isDirectory() || upper.equals("META-INF/MANIFEST.MF")
                    || upper.matches("META-INF/[^/]+\\.(SF|RSA|DSA|EC)")
                    || upper.matches("META-INF/SIG-[^/]+")) continue;
                if (entry.getSize() < 0 || entry.getSize() > 16_777_216) {
                    throw new SecurityException("Bad JAR entry size");
                }
                try (InputStream data = jar.getInputStream(entry)) {
                    uncompressed += data.transferTo(OutputStream.nullOutputStream());
                }
                if (uncompressed > 67_108_864) throw new SecurityException("Oversized expanded JAR");
                var signers = entry.getCodeSigners();
                if (signers == null || signers.length != 1) throw new SecurityException("Missing or ambiguous JAR signer");
                var certificate = signers[0].getSignerCertPath().getCertificates().getFirst();
                String actual = HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(certificate.getEncoded()));
                if (!actual.equals(expected)) throw new SecurityException("JAR signer does not match pin");
                if (name.endsWith(".class")) classes++;
            }
        }
        if (classes == 0) throw new SecurityException("No signed classes in JAR");
        System.out.println(expected);
        if (args.length == 3 && args[2].equals("--android")) {
            try (var jar = new JarFile(args[0], true)) {
                var entry = jar.getJarEntry("AndroidManifest.xml");
                if (entry == null || entry.getSize() > 16384) throw new SecurityException("Invalid Android manifest");
                try (var in = jar.getInputStream(entry)) {
                    System.out.println(java.util.Base64.getEncoder().encodeToString(in.readAllBytes()));
                }
            }
        }
    }
}
