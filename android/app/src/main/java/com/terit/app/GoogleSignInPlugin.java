package com.terit.app;

import android.os.CancellationSignal;
import androidx.annotation.NonNull;
import androidx.core.content.ContextCompat;
import androidx.credentials.Credential;
import androidx.credentials.CredentialManager;
import androidx.credentials.CredentialManagerCallback;
import androidx.credentials.CustomCredential;
import androidx.credentials.GetCredentialRequest;
import androidx.credentials.GetCredentialResponse;
import androidx.credentials.exceptions.GetCredentialCancellationException;
import androidx.credentials.exceptions.GetCredentialException;
import androidx.credentials.exceptions.NoCredentialException;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.android.libraries.identity.googleid.GetSignInWithGoogleOption;
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential;

/**
 * Google sign-in for the Android app. Google does not allow signing in inside the app's
 * WebView, so the app asks Android's own account picker (Credential Manager) for a Google ID
 * token, and the web code signs in to Firebase with it (src/lib/nativeAuth.ts).
 *
 * For this to work, the app's package name and signing-key SHA-1 must be added as an Android
 * app in the Firebase project (Project settings > Your apps), which creates the Android OAuth
 * client Google checks against.
 */
@CapacitorPlugin(name = "TeritGoogleSignIn")
public class GoogleSignInPlugin extends Plugin {

    @PluginMethod
    public void signIn(PluginCall call) {
        String serverClientId = call.getString("serverClientId");
        if (serverClientId == null || serverClientId.isEmpty()) {
            call.reject("Google sign-in is not set up in this build", "CONFIG");
            return;
        }
        GetSignInWithGoogleOption option = new GetSignInWithGoogleOption.Builder(serverClientId).build();
        GetCredentialRequest request = new GetCredentialRequest.Builder().addCredentialOption(option).build();
        CredentialManager manager = CredentialManager.create(getContext());
        manager.getCredentialAsync(
            getActivity(),
            request,
            new CancellationSignal(),
            ContextCompat.getMainExecutor(getContext()),
            new CredentialManagerCallback<GetCredentialResponse, GetCredentialException>() {
                @Override
                public void onResult(GetCredentialResponse response) {
                    Credential credential = response.getCredential();
                    if (credential instanceof CustomCredential
                        && GoogleIdTokenCredential.TYPE_GOOGLE_ID_TOKEN_CREDENTIAL.equals(credential.getType())) {
                        try {
                            GoogleIdTokenCredential google = GoogleIdTokenCredential.createFrom(credential.getData());
                            JSObject out = new JSObject();
                            out.put("idToken", google.getIdToken());
                            call.resolve(out);
                        } catch (Exception e) {
                            call.reject("Google returned an unreadable sign-in", "BAD_CREDENTIAL", e);
                        }
                    } else {
                        call.reject("Google returned an unexpected sign-in", "BAD_CREDENTIAL");
                    }
                }

                @Override
                public void onError(@NonNull GetCredentialException e) {
                    String code = "FAILED";
                    if (e instanceof GetCredentialCancellationException) code = "CANCELLED";
                    else if (e instanceof NoCredentialException) code = "NO_CREDENTIAL";
                    String message = e.getMessage() != null ? e.getMessage() : code;
                    call.reject(message, code, e);
                }
            }
        );
    }
}
