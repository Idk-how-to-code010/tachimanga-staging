import java.io.File;
import java.security.MessageDigest;
import java.util.HexFormat;
import com.android.apksig.ApkVerifier;

class VerifyApk {
    public static void main(String[] args) throws Exception {
        var result = new ApkVerifier.Builder(new File(args[0])).build().verify();
        if (!result.isVerified() || result.getSignerCertificates().size() != 1) {
            throw new SecurityException("Missing, invalid or ambiguous APK signature");
        }
        String actual = HexFormat.of().formatHex(
            MessageDigest.getInstance("SHA-256").digest(result.getSignerCertificates().getFirst().getEncoded())
        );
        if (!actual.equals(args[1])) throw new SecurityException("APK signer does not match pin");
        System.out.println(actual);
    }
}

